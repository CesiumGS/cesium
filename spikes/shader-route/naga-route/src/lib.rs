//! CS-32's translator: WGSL in, one GLSL ES 3.00 shader per requested entry
//! point out, with what the renderer needs to bind it (naga's reflection, by
//! WGSL name, group and binding), as JSON.
//!
//! The same code is the native command (`main.rs`) and, built for
//! wasm32-unknown-unknown, a plain C interface (`wasm` below) that exists only
//! so its size can be recorded against the published naga-wasm.

use naga::back::glsl;
use naga::proc::{BoundsCheckPolicies, BoundsCheckPolicy};
use naga::valid::{Capabilities, ValidationFlags, Validator};
use naga::{Handle, Module, ShaderStage};
use std::fmt::Write as _;

/// One entry point to write.
pub struct Request {
    pub entry: String,
    pub stage: ShaderStage,
}

/// Whether to let naga flip Y and remap Z from [0, 1] to [-1, 1]
/// (`ADJUST_COORDINATE_SPACE`). Off when the renderer has `EXT_clip_control`
/// (upper left, zero to one), on for the path without it.
///
/// `restrict_indices` writes naga's `Restrict` policies for indices and
/// buffers; off, every policy is `Unchecked`, as the published naga-wasm
/// writes (it exposes no policies), for the A/B. naga 30.0.2's GLSL writer
/// reads only the image-load policy, so on this route the setting changes
/// no output.
#[derive(Clone, Copy)]
pub struct Settings {
    pub adjust_coordinate_space: bool,
    pub restrict_indices: bool,
}

pub fn parse_stage(s: &str) -> Option<ShaderStage> {
    match s {
        "vertex" => Some(ShaderStage::Vertex),
        "fragment" => Some(ShaderStage::Fragment),
        _ => None,
    }
}

fn stage_name(s: ShaderStage) -> &'static str {
    match s {
        ShaderStage::Vertex => "vertex",
        ShaderStage::Fragment => "fragment",
        _ => "other",
    }
}

/// JSON string escaping (no serde: the crate links naga alone).
fn json_str(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn global_json(out: &mut String, module: &Module, h: Handle<naga::GlobalVariable>) {
    let g = &module.global_variables[h];
    out.push_str("{\"name\":");
    json_str(out, g.name.as_deref().unwrap_or(""));
    match &g.binding {
        Some(b) => {
            let _ = write!(out, ",\"group\":{},\"binding\":{}}}", b.group, b.binding);
        }
        None => out.push_str(",\"group\":null,\"binding\":null}"),
    }
}

/// The bounds-check policies. naga 30.0.2's GLSL writer applies only
/// `image_load` (`back/glsl/writer.rs`); the index, buffer and binding-array
/// policies do nothing on this route. `image_load` stays `Unchecked`: any
/// other policy clamps a `texelFetch`'s level with `textureQueryLevels`,
/// which GLSL ES 3.00 lacks, so every `textureLoad` with a level is
/// unwritable ("doesn't support Features(TEXTURE_LEVELS)"). What bounds an
/// out-of-range access on WebGL 2 is the API's own rules: the WebGL 2
/// specification's "Texel Fetches" section (zero, or (0, 0, 0, 1) from an
/// incomplete texture) and its "Out-of-Range Array Accesses" rule. The
/// engine's shaders don't clamp every image-load coordinate.
pub fn policies(settings: Settings) -> BoundsCheckPolicies {
    if !settings.restrict_indices {
        return BoundsCheckPolicies::default();
    }
    BoundsCheckPolicies {
        index: BoundsCheckPolicy::Restrict,
        buffer: BoundsCheckPolicy::Restrict,
        image_load: BoundsCheckPolicy::Unchecked,
        binding_array: BoundsCheckPolicy::Restrict,
    }
}

/// Parses and validates `wgsl`, then writes each requested entry point.
/// Returns the JSON document, or the first error as text.
pub fn translate(wgsl: &str, requests: &[Request], settings: Settings) -> Result<String, String> {
    let module = naga::front::wgsl::parse_str(wgsl).map_err(|e| e.emit_to_string(wgsl))?;
    // WebGL 2's capabilities: none of naga's optional ones.
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map_err(|e| e.emit_to_string(wgsl))?;
    let mut flags = glsl::WriterFlags::empty();
    if settings.adjust_coordinate_space {
        flags |= glsl::WriterFlags::ADJUST_COORDINATE_SPACE;
    }
    let options = glsl::Options {
        version: glsl::Version::Embedded {
            version: 300,
            is_webgl: true,
        },
        writer_flags: flags,
        binding_map: Default::default(),
        zero_initialize_workgroup_memory: false,
    };
    let mut out = String::from("{\"naga\":\"30.0.2\",\"adjustCoordinateSpace\":");
    out.push_str(if settings.adjust_coordinate_space { "true" } else { "false" });
    out.push_str(",\"restrictIndices\":");
    out.push_str(if settings.restrict_indices { "true" } else { "false" });
    out.push_str(",\"entries\":[");
    for (i, r) in requests.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        let pipeline = glsl::PipelineOptions {
            shader_stage: r.stage,
            entry_point: r.entry.clone(),
            multiview: None,
        };
        let mut text = String::new();
        let mut writer = glsl::Writer::new(&mut text, &module, &info, &options, &pipeline, policies(settings))
            .map_err(|e| format!("{} ({}): {e}", r.entry, stage_name(r.stage)))?;
        let reflection = writer
            .write()
            .map_err(|e| format!("{} ({}): {e}", r.entry, stage_name(r.stage)))?;
        out.push_str("{\"entry\":");
        json_str(&mut out, &r.entry);
        out.push_str(",\"stage\":");
        json_str(&mut out, stage_name(r.stage));
        // Combined samplers: naga's GLSL name, and the WGSL texture and sampler behind it.
        let mut textures: Vec<_> = reflection.texture_mapping.iter().collect();
        textures.sort_by(|a, b| a.0.cmp(b.0));
        out.push_str(",\"textures\":[");
        for (j, (name, mapping)) in textures.iter().enumerate() {
            if j > 0 {
                out.push(',');
            }
            out.push_str("{\"glsl\":");
            json_str(&mut out, name);
            out.push_str(",\"texture\":");
            global_json(&mut out, &module, mapping.texture);
            out.push_str(",\"sampler\":");
            match mapping.sampler {
                Some(s) => global_json(&mut out, &module, s),
                None => out.push_str("null"),
            }
            out.push('}');
        }
        // Uniform blocks: naga's GLSL block name, and the WGSL global behind it.
        let mut uniforms: Vec<_> = reflection.uniforms.iter().collect();
        uniforms.sort_by(|a, b| a.1.cmp(b.1));
        out.push_str("],\"uniforms\":[");
        for (j, (handle, name)) in uniforms.iter().enumerate() {
            if j > 0 {
                out.push(',');
            }
            out.push_str("{\"glsl\":");
            json_str(&mut out, name);
            out.push_str(",\"global\":");
            global_json(&mut out, &module, **handle);
            out.push('}');
        }
        let mut varying: Vec<_> = reflection.varying.iter().collect();
        varying.sort_by(|a, b| a.0.cmp(b.0));
        out.push_str("],\"varying\":[");
        for (j, (name, loc)) in varying.iter().enumerate() {
            if j > 0 {
                out.push(',');
            }
            out.push_str("{\"glsl\":");
            json_str(&mut out, name);
            let _ = write!(out, ",\"location\":{}}}", loc.location);
        }
        out.push_str("],\"glsl\":");
        json_str(&mut out, &text);
        out.push('}');
    }
    out.push_str("]}");
    Ok(out)
}

/// The C interface for the WebAssembly size record: the page writes a request
/// (`<flags>\n<stage> <entry>\n...\n\n<wgsl>`, flags space-separated from
/// `adjust` and `unchecked`) into memory from `alloc`, calls
/// `run`, and reads the JSON (or the error, `run` returning 1) at
/// `result_ptr` for `result_len` bytes. Built only for wasm32.
#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use std::cell::RefCell;

    thread_local! {
        static RESULT: RefCell<String> = const { RefCell::new(String::new()) };
    }

    #[no_mangle]
    pub extern "C" fn alloc(len: usize) -> *mut u8 {
        let mut v = Vec::<u8>::with_capacity(len);
        let p = v.as_mut_ptr();
        core::mem::forget(v);
        p
    }

    /// # Safety
    /// `ptr` and `len` come from `alloc` and the bytes written there.
    #[no_mangle]
    pub unsafe extern "C" fn run(ptr: *mut u8, len: usize) -> u32 {
        let bytes = Vec::from_raw_parts(ptr, len, len);
        let text = String::from_utf8_lossy(&bytes).into_owned();
        let (head, wgsl) = text.split_once("\n\n").unwrap_or(("", ""));
        let mut lines = head.lines();
        let flags: Vec<&str> = lines.next().unwrap_or("").split(' ').collect();
        let settings = Settings {
            adjust_coordinate_space: flags.contains(&"adjust"),
            restrict_indices: !flags.contains(&"unchecked"),
        };
        let requests: Vec<Request> = lines
            .filter_map(|l| {
                let (s, e) = l.split_once(' ')?;
                Some(Request {
                    entry: e.to_string(),
                    stage: parse_stage(s)?,
                })
            })
            .collect();
        let (code, out) = match translate(wgsl, &requests, settings) {
            Ok(json) => (0, json),
            Err(e) => (1, e),
        };
        RESULT.with(|r| *r.borrow_mut() = out);
        code
    }

    #[no_mangle]
    pub extern "C" fn result_ptr() -> *const u8 {
        RESULT.with(|r| r.borrow().as_ptr())
    }

    #[no_mangle]
    pub extern "C" fn result_len() -> usize {
        RESULT.with(|r| r.borrow().len())
    }
}
