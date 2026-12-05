//! CS-1836's throwaway image decoder: PNG, JPEG or WebP bytes into RGBA8
//! pixels in this module's memory, for Dyno's Lab to compare with the
//! platform's decoder (`createImageBitmap`) and to upload with
//! `queue.writeTexture`. Never shipped.
//!
//! The C interface, one image at a time (a module instance serves one thread):
//!
//! - `image_alloc(len) -> ptr` and `image_free(ptr, len)`: the page writes an image's
//!   bytes into the module's memory.
//! - `decode(kind, ptr, len) -> status`: 0 on success, then `out_ptr`,
//!   `out_len`, `out_width` and `out_height` describe the RGBA8 pixels,
//!   tightly packed, rows top to bottom, straight (not premultiplied) alpha,
//!   with no color management. `kind` is 1 PNG, 2 JPEG, 3 WebP.
//! - `release()`: frees the pixels.
//!
//! WebGPU has no three-channel 8-bit texture format, so every image comes out
//! as RGBA8: an image without alpha gets 255, inside the decode.

use std::cell::RefCell;
use std::io::Cursor;

/// The largest side accepted, in pixels, as a bound before any allocation
/// (2.0's `checkImage` bounds images before its decoder too).
const MAX_SIDE: u32 = 16_384;
/// The most pixel bytes one decode may allocate.
const MAX_BYTES: usize = 256 * 1024 * 1024;

pub const KIND_PNG: u32 = 1;
pub const KIND_JPEG: u32 = 2;
pub const KIND_WEBP: u32 = 3;

pub const OK: u32 = 0;
pub const ERR_KIND: u32 = 1;
pub const ERR_DECODE: u32 = 2;
pub const ERR_TOO_LARGE: u32 = 3;
pub const ERR_FORMAT: u32 = 4;

/// One decoded image.
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

thread_local! {
    static OUT: RefCell<Option<Image>> = const { RefCell::new(None) };
}

fn rgba_len(width: u32, height: u32) -> Result<usize, u32> {
    if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err(ERR_TOO_LARGE);
    }
    let n = (width as usize) * (height as usize) * 4;
    if n > MAX_BYTES {
        return Err(ERR_TOO_LARGE);
    }
    Ok(n)
}

/// Spreads `channels`-per-pixel samples at the start of `buf` to RGBA8 over
/// the whole of it, in place, from the last pixel back.
fn expand_in_place(buf: &mut [u8], channels: usize) {
    let pixels = buf.len() / 4;
    for i in (0..pixels).rev() {
        let s = i * channels;
        let d = i * 4;
        let (r, g, b, a) = match channels {
            1 => (buf[s], buf[s], buf[s], 255),
            2 => (buf[s], buf[s], buf[s], buf[s + 1]),
            3 => (buf[s], buf[s + 1], buf[s + 2], 255),
            _ => (buf[s], buf[s + 1], buf[s + 2], buf[s + 3]),
        };
        buf[d] = r;
        buf[d + 1] = g;
        buf[d + 2] = b;
        buf[d + 3] = a;
    }
}

pub fn decode_png(bytes: &[u8]) -> Result<Image, u32> {
    let mut decoder =
        png::Decoder::new_with_limits(Cursor::new(bytes), png::Limits { bytes: MAX_BYTES });
    // Palette and low bit depths to 8 bits, 16 bits to 8, alpha added where
    // missing (gray stays gray, with alpha).
    decoder.set_transformations(
        png::Transformations::EXPAND | png::Transformations::STRIP_16 | png::Transformations::ALPHA,
    );
    let mut reader = decoder.read_info().map_err(|_| ERR_DECODE)?;
    let (width, height) = {
        let info = reader.info();
        (info.width, info.height)
    };
    let len = rgba_len(width, height)?;
    let (color, depth) = reader.output_color_type();
    if depth != png::BitDepth::Eight {
        return Err(ERR_FORMAT);
    }
    let channels = match color {
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        png::ColorType::Indexed => return Err(ERR_FORMAT),
    };
    let mut rgba = vec![0u8; len];
    let frame = reader
        .next_frame(&mut rgba[..(width as usize) * (height as usize) * channels])
        .map_err(|_| ERR_DECODE)?;
    if frame.line_size != (width as usize) * channels {
        return Err(ERR_FORMAT);
    }
    if channels != 4 {
        expand_in_place(&mut rgba, channels);
    }
    Ok(Image {
        width,
        height,
        rgba,
    })
}

pub fn decode_jpeg(bytes: &[u8]) -> Result<Image, u32> {
    use zune_core::bytestream::ZCursor;
    use zune_core::colorspace::ColorSpace;
    use zune_core::options::DecoderOptions;
    let options = DecoderOptions::default()
        .set_max_width(MAX_SIDE as usize)
        .set_max_height(MAX_SIDE as usize)
        .jpeg_set_out_colorspace(ColorSpace::RGBA);
    let mut decoder = zune_jpeg::JpegDecoder::new_with_options(ZCursor::new(bytes), options);
    decoder.decode_headers().map_err(|_| ERR_DECODE)?;
    let info = decoder.info().ok_or(ERR_DECODE)?;
    let (width, height) = (u32::from(info.width), u32::from(info.height));
    let len = rgba_len(width, height)?;
    if decoder.output_colorspace() != Some(ColorSpace::RGBA)
        || decoder.output_buffer_size() != Some(len)
    {
        return Err(ERR_FORMAT);
    }
    let mut rgba = vec![0u8; len];
    decoder.decode_into(&mut rgba).map_err(|_| ERR_DECODE)?;
    Ok(Image {
        width,
        height,
        rgba,
    })
}

pub fn decode_webp(bytes: &[u8]) -> Result<Image, u32> {
    let mut decoder = image_webp::WebPDecoder::new(Cursor::new(bytes)).map_err(|_| ERR_DECODE)?;
    decoder.set_memory_limit(MAX_BYTES);
    let (width, height) = decoder.dimensions();
    let len = rgba_len(width, height)?;
    let channels = if decoder.has_alpha() { 4 } else { 3 };
    let need = decoder.output_buffer_size().ok_or(ERR_TOO_LARGE)?;
    if need != (width as usize) * (height as usize) * channels {
        return Err(ERR_FORMAT);
    }
    let mut rgba = vec![0u8; len];
    decoder
        .read_image(&mut rgba[..need])
        .map_err(|_| ERR_DECODE)?;
    if channels == 3 {
        expand_in_place(&mut rgba, 3);
    }
    Ok(Image {
        width,
        height,
        rgba,
    })
}

pub fn decode_kind(kind: u32, bytes: &[u8]) -> Result<Image, u32> {
    match kind {
        KIND_PNG => decode_png(bytes),
        KIND_JPEG => decode_jpeg(bytes),
        KIND_WEBP => decode_webp(bytes),
        _ => Err(ERR_KIND),
    }
}

/// A block of `len` bytes. It is the caller's, to give back with `image_free(ptr, len)`.
#[unsafe(no_mangle)]
pub extern "C" fn image_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` and `len` must be a block `image_alloc` returned, given back once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn image_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        // SAFETY: the caller passes a block from `image_alloc(len)`, whose capacity is `len.max(1)`.
        drop(unsafe { Vec::from_raw_parts(ptr, 0, len.max(1)) });
    }
}

/// # Safety
/// `ptr` and `len` must describe `len` initialized bytes in this module's memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn decode(kind: u32, ptr: *const u8, len: usize) -> u32 {
    release();
    if ptr.is_null() {
        return ERR_DECODE;
    }
    // SAFETY: the caller wrote `len` bytes at `ptr` (a block from `image_alloc`).
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    match decode_kind(kind, bytes) {
        Ok(image) => {
            OUT.with(|o| *o.borrow_mut() = Some(image));
            OK
        }
        Err(code) => code,
    }
}

fn with_out<T>(f: impl FnOnce(&Image) -> T, none: T) -> T {
    OUT.with(|o| o.borrow().as_ref().map(f).unwrap_or(none))
}

#[unsafe(no_mangle)]
pub extern "C" fn out_ptr() -> *const u8 {
    with_out(|i| i.rgba.as_ptr(), std::ptr::null())
}

#[unsafe(no_mangle)]
pub extern "C" fn out_len() -> usize {
    with_out(|i| i.rgba.len(), 0)
}

#[unsafe(no_mangle)]
pub extern "C" fn out_width() -> u32 {
    with_out(|i| i.width, 0)
}

#[unsafe(no_mangle)]
pub extern "C" fn out_height() -> u32 {
    with_out(|i| i.height, 0)
}

#[unsafe(no_mangle)]
pub extern "C" fn release() {
    OUT.with(|o| *o.borrow_mut() = None);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_rgb_in_place() {
        let mut buf = vec![1, 2, 3, 4, 5, 6, 0, 0];
        expand_in_place(&mut buf, 3);
        assert_eq!(buf, vec![1, 2, 3, 255, 4, 5, 6, 255]);
    }

    #[test]
    fn refuses_garbage_and_unknown_kinds() {
        let junk = [0u8, 1, 2, 3, 4, 5, 6, 7];
        assert!(decode_kind(KIND_PNG, &junk).is_err());
        assert!(decode_kind(KIND_JPEG, &junk).is_err());
        assert!(decode_kind(KIND_WEBP, &junk).is_err());
        assert_eq!(decode_kind(9, &junk).err(), Some(ERR_KIND));
    }
}
