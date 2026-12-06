//! A bounded reader of Protocol Buffers' wire format, for the MVT reader
//! (CS-1798). The runtime's own, not a crate: `reviews/source-readers.md`
//! says why (prost decodes into owned messages it allocates as it goes, so a
//! job can't charge them before they're made, and it has an open panic on
//! malformed input; mvt-reader, over prost, amplifies a tile's bytes into
//! allocations with no limit).
//!
//! It reads the wire format only, with no schema and no allocation: a
//! message is a run of fields, each a tag (a field number and a wire type)
//! and a value. Every read is checked against the bytes left and fails with
//! a refusal, never a panic. Groups (wire types 3 and 4), deprecated since
//! proto2 and absent from MVT, are refused.

use cesium_decoded_tile::Refusal;

const SHORT: Refusal = Refusal("a protobuf message ends inside a field");
const LONG_VARINT: Refusal = Refusal("a protobuf varint longer than 10 bytes");
const WIRE_TYPE: Refusal = Refusal("a protobuf wire type MVT doesn't use");

/// A field's value, by wire type.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Value<'a> {
    /// Wire type 0: a varint, as its 64 bits.
    Varint(u64),
    /// Wire type 1: eight bytes, little-endian.
    Fixed64(u64),
    /// Wire type 2: a length and that many bytes.
    Bytes(&'a [u8]),
    /// Wire type 5: four bytes, little-endian.
    Fixed32(u32),
}

/// The fields of one message, in order.
#[derive(Clone, Copy, Debug)]
pub struct Fields<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Fields<'a> {
    /// The fields of the message in `bytes`.
    pub fn new(bytes: &'a [u8]) -> Fields<'a> {
        Fields { bytes, at: 0 }
    }

    /// The bytes not yet read.
    pub fn left(&self) -> usize {
        self.bytes.len() - self.at
    }

    fn byte(&mut self) -> Result<u8, Refusal> {
        let b = *self.bytes.get(self.at).ok_or(SHORT)?;
        self.at += 1;
        Ok(b)
    }

    /// A varint: at most ten bytes, its bits past 64 dropped, as protobuf's
    /// own readers do.
    pub fn varint(&mut self) -> Result<u64, Refusal> {
        let mut value = 0u64;
        for i in 0..10 {
            let b = self.byte()?;
            value |= u64::from(b & 0x7f) << (7 * i);
            if b & 0x80 == 0 {
                return Ok(value);
            }
        }
        Err(LONG_VARINT)
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], Refusal> {
        if n > self.left() {
            return Err(SHORT);
        }
        let out = &self.bytes[self.at..self.at + n];
        self.at += n;
        Ok(out)
    }

    /// The next field's number and value, or `None` at the message's end.
    pub fn next_field(&mut self) -> Result<Option<(u32, Value<'a>)>, Refusal> {
        if self.left() == 0 {
            return Ok(None);
        }
        let tag = self.varint()?;
        let number = tag >> 3;
        if number == 0 || number > u64::from(u32::MAX >> 3) {
            return Err(Refusal("a protobuf field number outside 1 to 2^29 - 1"));
        }
        let value = match tag & 7 {
            0 => Value::Varint(self.varint()?),
            1 => {
                let b = self.take(8)?;
                let mut a = [0u8; 8];
                a.copy_from_slice(b);
                Value::Fixed64(u64::from_le_bytes(a))
            }
            2 => {
                let n = self.varint()?;
                if n > self.left() as u64 {
                    return Err(SHORT);
                }
                Value::Bytes(self.take(n as usize)?)
            }
            5 => {
                let b = self.take(4)?;
                let mut a = [0u8; 4];
                a.copy_from_slice(b);
                Value::Fixed32(u32::from_le_bytes(a))
            }
            _ => return Err(WIRE_TYPE),
        };
        Ok(Some((number as u32, value)))
    }
}

/// The values of a repeated `uint32` field, packed (wire type 2) or not
/// (wire type 0), as protobuf asks a reader to take either. Each value
/// past 32 bits is refused.
#[derive(Clone, Copy, Debug)]
pub enum Uint32s<'a> {
    Packed(Fields<'a>),
    One(Option<u64>),
}

impl<'a> Uint32s<'a> {
    /// The values a field holds, or a refusal for a wire type a repeated
    /// `uint32` can't have.
    pub fn of(value: Value<'a>) -> Result<Uint32s<'a>, Refusal> {
        match value {
            Value::Bytes(b) => Ok(Uint32s::Packed(Fields::new(b))),
            Value::Varint(v) => Ok(Uint32s::One(Some(v))),
            _ => Err(Refusal("a repeated uint32 of another wire type")),
        }
    }

    /// The next value, or `None` after the last.
    pub fn next_value(&mut self) -> Result<Option<u32>, Refusal> {
        let v = match self {
            Uint32s::Packed(f) => {
                if f.left() == 0 {
                    return Ok(None);
                }
                f.varint()?
            }
            Uint32s::One(v) => match v.take() {
                Some(v) => v,
                None => return Ok(None),
            },
        };
        u32::try_from(v)
            .map(Some)
            .map_err(|_| Refusal("a uint32 past 32 bits"))
    }
}

/// A varint field's value, or a refusal naming what it should have been.
pub fn varint(value: Value, what: &'static str) -> Result<u64, Refusal> {
    match value {
        Value::Varint(v) => Ok(v),
        _ => Err(Refusal(what)),
    }
}

/// A length-delimited field's bytes, or a refusal naming what they should
/// have been.
pub fn bytes<'a>(value: Value<'a>, what: &'static str) -> Result<&'a [u8], Refusal> {
    match value {
        Value::Bytes(b) => Ok(b),
        _ => Err(Refusal(what)),
    }
}

/// Protobuf's zigzag decoding of a signed value.
pub fn zigzag(v: u64) -> i64 {
    ((v >> 1) as i64) ^ -((v & 1) as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_each_wire_type_and_refuses_groups_short_fields_and_long_varints() {
        // Field 1 varint 300, field 2 fixed64, field 3 bytes "ab", field 4 fixed32.
        let mut m = vec![0x08, 0xac, 0x02, 0x11];
        m.extend_from_slice(&7u64.to_le_bytes());
        m.extend_from_slice(&[0x1a, 2, b'a', b'b', 0x25]);
        m.extend_from_slice(&9u32.to_le_bytes());
        let mut f = Fields::new(&m);
        assert_eq!(f.next_field().unwrap(), Some((1, Value::Varint(300))));
        assert_eq!(f.next_field().unwrap(), Some((2, Value::Fixed64(7))));
        assert_eq!(f.next_field().unwrap(), Some((3, Value::Bytes(b"ab"))));
        assert_eq!(f.next_field().unwrap(), Some((4, Value::Fixed32(9))));
        assert_eq!(f.next_field().unwrap(), None);

        assert_eq!(Fields::new(&[0x0b]).next_field(), Err(WIRE_TYPE));
        assert_eq!(Fields::new(&[0x1a, 5, 1]).next_field(), Err(SHORT));
        assert_eq!(Fields::new(&[0x08]).next_field(), Err(SHORT));
        assert_eq!(Fields::new(&[0x08, 0x80]).next_field(), Err(SHORT));
        let long = [
            0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01,
        ];
        assert_eq!(Fields::new(&long).next_field(), Err(LONG_VARINT));
        assert!(Fields::new(&[0x00, 0x00]).next_field().is_err()); // field 0
        // A length near 2^64 is short, not an overflow.
        let huge = [
            0x1a, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01,
        ];
        assert_eq!(Fields::new(&huge).next_field(), Err(SHORT));
    }

    #[test]
    fn reads_packed_and_unpacked_uint32s_and_refuses_values_past_32_bits() {
        let mut packed = Uint32s::of(Value::Bytes(&[1, 0xac, 0x02])).unwrap();
        assert_eq!(packed.next_value().unwrap(), Some(1));
        assert_eq!(packed.next_value().unwrap(), Some(300));
        assert_eq!(packed.next_value().unwrap(), None);
        let mut one = Uint32s::of(Value::Varint(5)).unwrap();
        assert_eq!(one.next_value().unwrap(), Some(5));
        assert_eq!(one.next_value().unwrap(), None);
        let mut big = Uint32s::of(Value::Varint(1 << 32)).unwrap();
        assert!(big.next_value().is_err());
        assert!(Uint32s::of(Value::Fixed32(1)).is_err());
        assert_eq!(zigzag(0), 0);
        assert_eq!(zigzag(1), -1);
        assert_eq!(zigzag(2), 1);
        assert_eq!(zigzag(u64::MAX), i64::MIN);
    }
}
