//! A JSON parser for tileset JSON: RFC 8259's grammar, bounded.
//!
//! Tileset JSON is untrusted input, so the parser is strict and every
//! allocation it makes is charged to the job's [`Budget`] before it is made,
//! by the capacity it reserves: its scratch stacks of elements and members
//! as they grow ([`reserve`]), each array's and object's own vector at its
//! exact size when it closes, and an unescaped string at its escaped
//! length, which bounds it. It nests at most [`MAX_JSON_DEPTH`] arrays and
//! objects. It reads what
//! JavaScript's `JSON.parse` reads after a `TextDecoder` (the engine's old
//! path), with the same results: numbers correctly rounded to the nearest
//! double (Rust's `f64` parse is), a later duplicate key winning over an
//! earlier one ([`Object::get`]), a leading byte-order mark dropped, and
//! invalid UTF-8 replaced by U+FFFD (the decoder's replacement, which the
//! caller applies before this parser runs). One difference: an escaped lone
//! surrogate (`"\uD800"`), which a JavaScript string can hold and a Rust
//! string can't, becomes U+FFFD.
//!
//! A refusal is fixed text that names the rule broken, never the input.

use std::borrow::Cow;
use std::ops::Range;

use cesium_decoded_tile::{Budget, Refusal};

/// How deeply arrays and objects may nest: 512. A tile tree takes two
/// levels per tile level (`"children": [{ … }]`), so this allows trees
/// about 250 levels deep; real ones are under 64.
pub const MAX_JSON_DEPTH: usize = 512;

/// A parsed JSON value. Strings without escapes borrow the input.
#[derive(Debug, PartialEq)]
pub enum Value<'a> {
    Null,
    Bool(bool),
    Number(f64),
    String(Cow<'a, str>),
    Array(Vec<Value<'a>>),
    Object(Object<'a>),
}

/// A JSON object: its members in the input's order, and where it is in the
/// input.
#[derive(Debug, PartialEq)]
pub struct Object<'a> {
    pub members: Vec<(Cow<'a, str>, Value<'a>)>,
    /// The object's text in the input, from `{` to `}` inclusive.
    pub span: Range<usize>,
}

impl<'a> Object<'a> {
    /// The value of `key`: the last member of that name, as `JSON.parse`
    /// keeps the last.
    pub fn get(&self, key: &str) -> Option<&Value<'a>> {
        self.members
            .iter()
            .rev()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value)
    }
}

impl<'a> Value<'a> {
    /// The object, when this is one.
    pub fn as_object(&self) -> Option<&Object<'a>> {
        match self {
            Value::Object(object) => Some(object),
            _ => None,
        }
    }
}

/// Makes room in `v` for `additional` more, charging `budget` for the bytes
/// its capacity grows by before it grows: doubling, as a vector's push
/// would, so the charges stay proportional to what is kept.
pub(crate) fn reserve<T>(
    v: &mut Vec<T>,
    additional: usize,
    budget: &mut Budget,
) -> Result<(), Refusal> {
    let need = v.len().checked_add(additional).ok_or(OUT_OF_MEMORY)?;
    if need <= v.capacity() {
        return Ok(());
    }
    let capacity = need.max(v.capacity().saturating_mul(2)).max(4);
    let grow = (capacity - v.capacity()) as u64;
    budget.charge(grow.saturating_mul(size_of::<T>() as u64))?;
    v.try_reserve_exact(capacity - v.len())
        .map_err(|_| OUT_OF_MEMORY)
}

/// A vector of exactly `count` elements' room, charged first.
pub(crate) fn exact<T>(count: usize, budget: &mut Budget) -> Result<Vec<T>, Refusal> {
    budget.charge((count as u64).saturating_mul(size_of::<T>() as u64))?;
    let mut out = Vec::new();
    out.try_reserve_exact(count).map_err(|_| OUT_OF_MEMORY)?;
    Ok(out)
}

pub(crate) const OUT_OF_MEMORY: Refusal = Refusal("out of memory");

/// Parses `text` as one JSON value, surrounded by whitespace at most.
pub fn parse<'a>(text: &'a str, budget: &mut Budget) -> Result<Value<'a>, Refusal> {
    let mut parser = Parser {
        text,
        bytes: text.as_bytes(),
        at: 0,
        depth: 0,
        budget,
        values: Vec::new(),
        members: Vec::new(),
    };
    parser.space();
    let value = parser.value()?;
    parser.space();
    if parser.at != parser.bytes.len() {
        return Err(Refusal("tileset JSON: more after its value"));
    }
    Ok(value)
}

struct Parser<'a, 'b> {
    text: &'a str,
    bytes: &'a [u8],
    at: usize,
    depth: usize,
    budget: &'b mut Budget,
    /// Elements of the arrays being read, innermost last: each array takes
    /// its own off the end, at its exact size, when it closes.
    values: Vec<Value<'a>>,
    /// Members of the objects being read, likewise.
    members: Vec<(Cow<'a, str>, Value<'a>)>,
}

#[cfg(test)]
const VALUE_BYTES: u64 = size_of::<Value>() as u64;

impl<'a> Parser<'a, '_> {
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    /// Skips JSON's four whitespace characters.
    fn space(&mut self) {
        while let Some(b' ' | b'\t' | b'\n' | b'\r') = self.peek() {
            self.at += 1;
        }
    }

    fn literal(&mut self, word: &[u8], value: Value<'a>) -> Result<Value<'a>, Refusal> {
        if self.bytes[self.at..].starts_with(word) {
            self.at += word.len();
            Ok(value)
        } else {
            Err(Refusal("tileset JSON: an unexpected character"))
        }
    }

    fn value(&mut self) -> Result<Value<'a>, Refusal> {
        match self.peek() {
            Some(b'{') => self.object(),
            Some(b'[') => self.array(),
            Some(b'"') => Ok(Value::String(self.string()?)),
            Some(b't') => self.literal(b"true", Value::Bool(true)),
            Some(b'f') => self.literal(b"false", Value::Bool(false)),
            Some(b'n') => self.literal(b"null", Value::Null),
            Some(b'-' | b'0'..=b'9') => self.number(),
            Some(_) => Err(Refusal("tileset JSON: an unexpected character")),
            None => Err(Refusal("tileset JSON: ends early")),
        }
    }

    fn enter(&mut self) -> Result<(), Refusal> {
        self.depth += 1;
        if self.depth > MAX_JSON_DEPTH {
            return Err(Refusal("tileset JSON: nests deeper than MAX_JSON_DEPTH"));
        }
        Ok(())
    }

    fn array(&mut self) -> Result<Value<'a>, Refusal> {
        self.enter()?;
        self.at += 1; // [
        let start = self.values.len();
        self.space();
        if self.peek() == Some(b']') {
            self.at += 1;
        } else {
            loop {
                self.space();
                let value = self.value()?;
                reserve(&mut self.values, 1, self.budget)?;
                self.values.push(value);
                self.space();
                match self.peek() {
                    Some(b',') => self.at += 1,
                    Some(b']') => {
                        self.at += 1;
                        break;
                    }
                    Some(_) => return Err(Refusal("tileset JSON: an unexpected character")),
                    None => return Err(Refusal("tileset JSON: ends early")),
                }
            }
        }
        self.depth -= 1;
        // Exactly as many as it holds, charged before it is made.
        let mut elements = exact(self.values.len() - start, self.budget)?;
        elements.extend(self.values.drain(start..));
        Ok(Value::Array(elements))
    }

    fn object(&mut self) -> Result<Value<'a>, Refusal> {
        self.enter()?;
        let open = self.at;
        self.at += 1; // {
        let start = self.members.len();
        self.space();
        if self.peek() == Some(b'}') {
            self.at += 1;
        } else {
            loop {
                self.space();
                if self.peek() != Some(b'"') {
                    return Err(match self.peek() {
                        None => Refusal("tileset JSON: ends early"),
                        Some(_) => Refusal("tileset JSON: an object's key isn't a string"),
                    });
                }
                let key = self.string()?;
                self.space();
                if self.peek() != Some(b':') {
                    return Err(Refusal("tileset JSON: an unexpected character"));
                }
                self.at += 1;
                self.space();
                let value = self.value()?;
                reserve(&mut self.members, 1, self.budget)?;
                self.members.push((key, value));
                self.space();
                match self.peek() {
                    Some(b',') => self.at += 1,
                    Some(b'}') => {
                        self.at += 1;
                        break;
                    }
                    Some(_) => return Err(Refusal("tileset JSON: an unexpected character")),
                    None => return Err(Refusal("tileset JSON: ends early")),
                }
            }
        }
        self.depth -= 1;
        let mut members = exact(self.members.len() - start, self.budget)?;
        members.extend(self.members.drain(start..));
        Ok(Value::Object(Object {
            members,
            span: open..self.at,
        }))
    }

    fn digits(&mut self) -> usize {
        let start = self.at;
        while let Some(b'0'..=b'9') = self.peek() {
            self.at += 1;
        }
        self.at - start
    }

    fn number(&mut self) -> Result<Value<'a>, Refusal> {
        const BAD: Refusal = Refusal("tileset JSON: a number isn't JSON's");
        let start = self.at;
        if self.peek() == Some(b'-') {
            self.at += 1;
        }
        match self.peek() {
            Some(b'0') => self.at += 1,
            Some(b'1'..=b'9') => {
                self.digits();
            }
            _ => return Err(BAD),
        }
        if self.peek() == Some(b'.') {
            self.at += 1;
            if self.digits() == 0 {
                return Err(BAD);
            }
        }
        if let Some(b'e' | b'E') = self.peek() {
            self.at += 1;
            if let Some(b'+' | b'-') = self.peek() {
                self.at += 1;
            }
            if self.digits() == 0 {
                return Err(BAD);
            }
        }
        // JSON's number grammar is a subset of what Rust's parse takes, and
        // the parse rounds correctly, as `JSON.parse` does; past f64's range
        // it is infinite, as there.
        self.text[start..self.at]
            .parse::<f64>()
            .map(Value::Number)
            .map_err(|_| BAD)
    }

    fn hex4(&mut self) -> Result<u32, Refusal> {
        const BAD: Refusal = Refusal("tileset JSON: a \\u escape isn't four hex digits");
        let Some(digits) = self.bytes.get(self.at..self.at + 4) else {
            return Err(BAD);
        };
        let mut value = 0u32;
        for &digit in digits {
            let nibble = match digit {
                b'0'..=b'9' => digit - b'0',
                b'a'..=b'f' => digit - b'a' + 10,
                b'A'..=b'F' => digit - b'A' + 10,
                _ => return Err(BAD),
            };
            value = value << 4 | u32::from(nibble);
        }
        self.at += 4;
        Ok(value)
    }

    /// A string at `"`: borrowed when it has no escape.
    fn string(&mut self) -> Result<Cow<'a, str>, Refusal> {
        self.at += 1; // "
        let start = self.at;
        loop {
            match self.peek() {
                None => return Err(Refusal("tileset JSON: a string isn't closed")),
                Some(b'"') => {
                    let text = &self.text[start..self.at];
                    self.at += 1;
                    return Ok(Cow::Borrowed(text));
                }
                Some(b'\\') => break,
                Some(0..0x20) => {
                    return Err(Refusal(
                        "tileset JSON: a control character in a string isn't escaped",
                    ));
                }
                Some(_) => self.at += 1,
            }
        }
        // An escape: unescape from here into an owned string. Unescaping
        // never lengthens (`\uXXXX` is 6 bytes for at most 3, a pair 12 for
        // 4, every other escape 2 for 1), so the string's escaped length
        // bounds its room, charged before it is reserved.
        let mut end = self.at;
        loop {
            match self.bytes.get(end) {
                None => return Err(Refusal("tileset JSON: a string isn't closed")),
                Some(b'"') => break,
                Some(b'\\') => end += 2,
                Some(_) => end += 1,
            }
        }
        let mut out = String::new();
        let room = end - start;
        self.budget.charge(room as u64)?;
        out.try_reserve_exact(room).map_err(|_| OUT_OF_MEMORY)?;
        out.push_str(&self.text[start..self.at]);
        loop {
            match self.peek() {
                None => return Err(Refusal("tileset JSON: a string isn't closed")),
                Some(b'"') => {
                    self.at += 1;
                    return Ok(Cow::Owned(out));
                }
                Some(b'\\') => {
                    self.at += 1;
                    let Some(kind) = self.peek() else {
                        return Err(Refusal("tileset JSON: a string isn't closed"));
                    };
                    self.at += 1;
                    match kind {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{8}'),
                        b'f' => out.push('\u{c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let unit = self.hex4()?;
                            let c = if (0xD800..0xDC00).contains(&unit)
                                && self.bytes[self.at..].starts_with(b"\\u")
                            {
                                // A high surrogate: a low one completes it.
                                let back = self.at;
                                self.at += 2;
                                let low = self.hex4()?;
                                if (0xDC00..0xE000).contains(&low) {
                                    char::from_u32(
                                        0x10000 + ((unit - 0xD800) << 10) + (low - 0xDC00),
                                    )
                                } else {
                                    // Not its pair: read that escape on its own.
                                    self.at = back;
                                    None
                                }
                            } else {
                                char::from_u32(unit)
                            };
                            // A lone surrogate is U+FFFD (the module's one difference).
                            out.push(c.unwrap_or('\u{FFFD}'));
                        }
                        _ => return Err(Refusal("tileset JSON: an escape JSON doesn't have")),
                    }
                }
                Some(0..0x20) => {
                    return Err(Refusal(
                        "tileset JSON: a control character in a string isn't escaped",
                    ));
                }
                Some(_) => {
                    // Copy the run up to the next quote or escape whole: the
                    // input is UTF-8, so the run ends on a character's edge.
                    let run = self.at;
                    while let Some(b) = self.peek() {
                        if b == b'"' || b == b'\\' || b < 0x20 {
                            break;
                        }
                        self.at += 1;
                    }
                    out.push_str(&self.text[run..self.at]);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(text: &str) -> Result<Value<'_>, Refusal> {
        parse(text, &mut Budget::job())
    }

    #[test]
    fn reads_every_kind_of_value() {
        let v = parsed(r#" {"a": [1, -0.5, 2e3, true, false, null], "b": {"c": "d"}} "#).unwrap();
        let o = v.as_object().unwrap();
        assert_eq!(
            o.get("a"),
            Some(&Value::Array(vec![
                Value::Number(1.0),
                Value::Number(-0.5),
                Value::Number(2000.0),
                Value::Bool(true),
                Value::Bool(false),
                Value::Null,
            ]))
        );
        let b = o.get("b").unwrap().as_object().unwrap();
        assert_eq!(b.get("c"), Some(&Value::String(Cow::Borrowed("d"))));
        assert_eq!(
            &r#" {"a": [1, -0.5, 2e3, true, false, null], "b": {"c": "d"}} "#[b.span.clone()],
            r#"{"c": "d"}"#
        );
    }

    #[test]
    fn keeps_the_last_of_a_duplicate_key_as_json_parse_does() {
        let v = parsed(r#"{"a": 1, "a": 2}"#).unwrap();
        assert_eq!(v.as_object().unwrap().get("a"), Some(&Value::Number(2.0)));
    }

    #[test]
    fn rounds_numbers_as_json_parse_does() {
        for (text, expected) in [
            ("0.1", 0.1),
            ("-0", -0.0),
            ("1e400", f64::INFINITY),
            ("-1e400", f64::NEG_INFINITY),
            ("1e-400", 0.0),
            ("6378137.000000001", 6378137.000000001),
            ("9007199254740993", 9007199254740992.0),
            ("2.2250738585072011e-308", 2.225073858507201e-308),
        ] {
            let Value::Number(n) = parsed(text).unwrap() else {
                panic!("{text}");
            };
            assert_eq!(n.to_bits(), expected.to_bits(), "{text}");
        }
    }

    #[test]
    fn unescapes_strings_and_pairs_surrogates() {
        let v = parsed(r#""a\"b\\c\/d\b\f\n\r\t\u00e9\ud83d\ude00""#).unwrap();
        assert_eq!(
            v,
            Value::String(Cow::Owned(
                "a\"b\\c/d\u{8}\u{c}\n\r\t\u{e9}\u{1F600}".into()
            ))
        );
        // A lone surrogate, high or low, and a high one before a non-low escape.
        let v = parsed(r#""\ud800x\udc00\ud800\u0041""#).unwrap();
        assert_eq!(
            v,
            Value::String(Cow::Owned("\u{FFFD}x\u{FFFD}\u{FFFD}A".into()))
        );
        // Characters past ASCII copy whole around an escape.
        let v = parsed("\"é\\n漢字\"").unwrap();
        assert_eq!(v, Value::String(Cow::Owned("é\n漢字".into())));
    }

    #[test]
    fn refuses_what_json_parse_refuses() {
        for text in [
            "",
            " ",
            "{",
            "[1,]",
            "{\"a\":1,}",
            "[1 2]",
            "01",
            "1.",
            ".5",
            "1e",
            "+1",
            "-",
            "NaN",
            "Infinity",
            "'a'",
            "\"a",
            "\"\\x\"",
            "\"\\u12\"",
            "\"\\u12g4\"",
            "\"a\nb\"",
            "{a:1}",
            "{\"a\" 1}",
            "[1] x",
            "tru",
            "nul",
            "\u{FEFF}1",
        ] {
            assert!(parsed(text).is_err(), "{text:?}");
        }
    }

    #[test]
    fn refuses_nesting_past_the_limit_and_takes_it_at_the_limit() {
        let at = "[".repeat(MAX_JSON_DEPTH) + &"]".repeat(MAX_JSON_DEPTH);
        assert!(parsed(&at).is_ok());
        let past = "[".repeat(MAX_JSON_DEPTH + 1) + &"]".repeat(MAX_JSON_DEPTH + 1);
        assert_eq!(
            parsed(&past),
            Err(Refusal("tileset JSON: nests deeper than MAX_JSON_DEPTH"))
        );
    }

    #[test]
    fn charges_what_it_keeps_by_capacity_before_it_allocates() {
        // 1,000 elements: the scratch stack doubles from 4 to 1,024, and the
        // array's own vector holds exactly 1,000.
        let text = "[".to_string() + &vec!["1"; 1000].join(",") + "]";
        let cost = (1024 + 1000) * VALUE_BYTES;
        let mut short = Budget::new(cost - 1);
        assert_eq!(
            parse(&text, &mut short),
            Err(Refusal("past the job's byte budget (JOB_BYTES)"))
        );
        let mut enough = Budget::new(cost);
        assert!(parse(&text, &mut enough).is_ok());
        assert_eq!(enough.left(), 0);
    }

    #[test]
    fn charges_an_escaped_string_its_escaped_length_first() {
        // 2 + 6 + 1 bytes between the quotes; 4 bytes once unescaped.
        let text = r#""\n\u00e9x""#;
        let mut short = Budget::new(8);
        assert!(parse(text, &mut short).is_err());
        let mut enough = Budget::new(9);
        assert_eq!(
            parse(text, &mut enough),
            Ok(Value::String(Cow::Owned("\n\u{e9}x".into())))
        );
        assert_eq!(enough.left(), 0);
        // Not closed: refused before anything is charged.
        let mut budget = Budget::new(100);
        assert!(parse(r#""a\n"#, &mut budget).is_err());
        assert_eq!(budget.left(), 100);
    }
}
