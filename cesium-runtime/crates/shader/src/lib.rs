//! The shader module (`docs/design/wgsl-input.md`, section 4.3, in Cesium
//! 2.0's repository): naga's WGSL front end, its validator and its GLSL
//! writer, and the checks that run over naga's IR.
//!
//! **It compiles trusted engine and host shaders only** (CS-1671 A). Content
//! that crosses a trust boundary never carries shader code: its styling is
//! declarative, and Slang and WGSL are for trusted code only.
//!
//! One naga version (CS-57), built two ways from this crate:
//!
//! - natively, as the `cesium-shader-cli` program, which translates the engine's
//!   own WGSL to GLSL ES at build time (CS-32);
//! - as WebAssembly (`wasm.rs`), the shader module a browser fetches lazily.
//!
//! The checks (loops, indices, what a hook may not use) come with their own
//! item (CS-58). Today the crate parses and validates a WGSL module and
//! writes GLSL ES for one entry point.

#[cfg(target_arch = "wasm32")]
mod wasm;

/// The one naga version this workspace pins (CS-57), for a cache key and a
/// report. A test checks it against `Cargo.toml` and `Cargo.lock`.
pub const NAGA_VERSION: &str = "31.0.1";

use naga::valid::{Capabilities, ValidationFlags, Validator};

/// Parses `source` as WGSL and validates it with every validation flag on and
/// no optional capability. Returns the first error's text.
pub fn validate_wgsl(source: &str) -> Result<(), String> {
    let module = naga::front::wgsl::parse_str(source).map_err(|e| e.to_string())?;
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Every module-scope name in `source` as naga holds it after parsing and
/// validating: functions (entry points excluded), named structs, constants,
/// overrides and global variables. Names naga makes for its own predeclared
/// types (a `__` prefix) are left out. In order of kind, then of declaration.
/// It reads the module as naga's IR, not as text, so a check on names doesn't
/// depend on how the source spells a declaration.
pub fn module_scope_names(source: &str) -> Result<Vec<String>, String> {
    let module = naga::front::wgsl::parse_str(source).map_err(|e| e.to_string())?;
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map_err(|e| e.to_string())?;
    let mut names: Vec<String> = Vec::new();
    names.extend(module.functions.iter().filter_map(|(_, f)| f.name.clone()));
    names.extend(module.types.iter().filter_map(|(_, t)| match t.inner {
        naga::TypeInner::Struct { .. } => t.name.clone(),
        _ => None,
    }));
    names.extend(module.constants.iter().filter_map(|(_, c)| c.name.clone()));
    names.extend(module.overrides.iter().filter_map(|(_, o)| o.name.clone()));
    names.extend(
        module
            .global_variables
            .iter()
            .filter_map(|(_, g)| g.name.clone()),
    );
    names.retain(|n| !n.starts_with("__"));
    Ok(names)
}

/// The stage of the entry point to write.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Vertex,
    Fragment,
}

/// What `write_glsl` returns: the program, and what its reflection names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Glsl {
    /// The GLSL ES 3.00 program, whole, with the entry point as `main`.
    pub code: String,
    /// The names naga gave the uniform blocks, sorted.
    pub uniform_blocks: Vec<String>,
    /// Each texture naga wrote: the name in the program, the WGSL global it
    /// came from, and the WGSL sampler global combined with it, if any.
    /// Sorted by name.
    pub textures: Vec<GlslTexture>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GlslTexture {
    pub name: String,
    pub texture: String,
    pub sampler: Option<String>,
}

impl Glsl {
    /// The result as JSON, written by hand: the crate has no serializer.
    pub fn to_json(&self) -> String {
        let glsl = self;
        let mut out = String::from("{\"code\":");
        json_string(&mut out, &glsl.code);
        out.push_str(",\"uniformBlocks\":[");
        for (i, name) in glsl.uniform_blocks.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            json_string(&mut out, name);
        }
        out.push_str("],\"textures\":[");
        for (i, t) in glsl.textures.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"name\":");
            json_string(&mut out, &t.name);
            out.push_str(",\"texture\":");
            json_string(&mut out, &t.texture);
            out.push_str(",\"sampler\":");
            match &t.sampler {
                Some(s) => json_string(&mut out, s),
                None => out.push_str("null"),
            }
            out.push('}');
        }
        out.push_str("]}");
        out
    }
}

/// A list of names as a JSON array of strings.
pub fn names_json(names: &[String]) -> String {
    let mut out = String::from("[");
    for (i, name) in names.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        json_string(&mut out, name);
    }
    out.push(']');
    out
}

fn json_string(out: &mut String, text: &str) {
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// Parses and validates `source` (every validation flag on, no optional
/// capability), then writes entry point `entry` of stage `stage` as GLSL ES
/// 3.00 for WebGL 2. naga's GLSL writer applies only the `image_load` bounds
/// policy, which stays `Unchecked`: `Restrict` needs `textureQueryLevels`,
/// which GLSL ES 3.00 lacks. So naga bounds no access here. Out-of-range
/// accesses are bounded by WebGL 2's own rules (the "Texel Fetches" and
/// "Out-of-Range Array Accesses" sections), and the engine's shaders don't
/// clamp every coordinate. The clip-space adjustment is on because the
/// irGlsl cross-check needs it (`test/irGlsl.test.ts`, the `gl_Position.yz`
/// test); the hook route will need a flag to turn it off.
/// Returns the first error's text.
pub fn write_glsl(source: &str, stage: Stage, entry: &str) -> Result<Glsl, String> {
    use naga::back::glsl::{Options, PipelineOptions, Version, Writer};
    use naga::proc::{BoundsCheckPolicies, BoundsCheckPolicy};

    let module = naga::front::wgsl::parse_str(source).map_err(|e| e.to_string())?;
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map_err(|e| e.to_string())?;
    let options = Options {
        version: Version::Embedded {
            version: 300,
            is_webgl: true,
        },
        ..Options::default()
    };
    let pipeline = PipelineOptions {
        shader_stage: match stage {
            Stage::Vertex => naga::ShaderStage::Vertex,
            Stage::Fragment => naga::ShaderStage::Fragment,
        },
        entry_point: entry.to_string(),
        multiview: None,
    };
    // The GLSL writer ignores `index` and `buffer` (it reads only
    // `image_load`); they are kept as written and bound nothing.
    let policies = BoundsCheckPolicies {
        index: BoundsCheckPolicy::Restrict,
        buffer: BoundsCheckPolicy::Restrict,
        ..BoundsCheckPolicies::default()
    };
    let mut code = String::new();
    let reflection = Writer::new(&mut code, &module, &info, &options, &pipeline, policies)
        .and_then(|mut writer| writer.write())
        .map_err(|e| e.to_string())?;
    let global_name = |h: naga::Handle<naga::GlobalVariable>| {
        module.global_variables[h].name.clone().unwrap_or_default()
    };
    let mut uniform_blocks: Vec<String> = reflection.uniforms.values().cloned().collect();
    uniform_blocks.sort();
    let mut textures: Vec<GlslTexture> = reflection
        .texture_mapping
        .iter()
        .map(|(name, m)| GlslTexture {
            name: name.clone(),
            texture: global_name(m.texture),
            sampler: m.sampler.map(global_name),
        })
        .collect();
    textures.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(Glsl {
        code,
        uniform_blocks,
        textures,
    })
}

#[cfg(test)]
mod tests {
    use super::{Stage, module_scope_names, validate_wgsl, write_glsl};

    #[test]
    fn accepts_a_valid_module() {
        let source = "fn double(x: f32) -> f32 { return x * 2.0; }";
        assert!(validate_wgsl(source).is_ok());
    }

    #[test]
    fn refuses_a_type_error() {
        let source = "fn bad() -> f32 { return 1u; }";
        assert!(validate_wgsl(source).is_err());
    }

    #[test]
    fn refuses_a_parse_error() {
        assert!(validate_wgsl("fn (").is_err());
    }

    #[test]
    fn the_naga_version_is_the_pinned_one() {
        let manifest = include_str!("../Cargo.toml");
        assert!(
            manifest.contains(&format!("naga = {{ version = \"={}\"", super::NAGA_VERSION)),
            "crates/shader/Cargo.toml doesn't pin naga to NAGA_VERSION"
        );
        let lock = include_str!("../../../Cargo.lock");
        assert!(
            lock.contains(&format!(
                "name = \"naga\"\nversion = \"{}\"",
                super::NAGA_VERSION
            )),
            "Cargo.lock holds another naga than NAGA_VERSION"
        );
        assert_eq!(
            lock.matches("name = \"naga\"\n").count(),
            1,
            "more than one naga"
        );
    }

    const VERTEX: &str = "struct U { scale: f32 }\n\
        @group(0) @binding(0) var<uniform> u: U;\n\
        @vertex fn vs(@location(0) p: vec2<f32>) -> @builtin(position) vec4<f32> {\n\
          return vec4<f32>(p * u.scale, 0.0, 1.0);\n\
        }";

    #[test]
    fn writes_glsl_es_300_for_a_vertex_entry_point() {
        let glsl = write_glsl(VERTEX, Stage::Vertex, "vs").unwrap();
        assert!(glsl.code.starts_with("#version 300 es\n"), "{}", glsl.code);
        assert!(glsl.code.contains("layout(location = 0) in vec2"));
        assert_eq!(glsl.uniform_blocks.len(), 1);
        assert!(glsl.code.contains(&glsl.uniform_blocks[0]));
    }

    #[test]
    fn refuses_a_missing_entry_point() {
        assert!(write_glsl(VERTEX, Stage::Vertex, "nope").is_err());
        assert!(write_glsl(VERTEX, Stage::Fragment, "vs").is_err());
    }

    #[test]
    fn names_a_texture_and_its_sampler() {
        let source = "@group(0) @binding(1) var t: texture_2d<f32>;\n\
            @group(0) @binding(2) var s: sampler;\n\
            @fragment fn fs(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {\n\
              return textureSample(t, s, p.xy);\n\
            }";
        let glsl = write_glsl(source, Stage::Fragment, "fs").unwrap();
        assert_eq!(glsl.textures.len(), 1);
        assert_eq!(glsl.textures[0].texture, "t");
        assert_eq!(glsl.textures[0].sampler.as_deref(), Some("s"));
    }

    #[test]
    fn json_escapes_what_it_must() {
        let glsl = super::Glsl {
            code: "a\"b\\c\nd\u{1}".to_string(),
            uniform_blocks: vec!["u".to_string()],
            textures: vec![super::GlslTexture {
                name: "t".into(),
                texture: "t".into(),
                sampler: None,
            }],
        };
        assert_eq!(
            glsl.to_json(),
            "{\"code\":\"a\\\"b\\\\c\\nd\\u0001\",\"uniformBlocks\":[\"u\"],\"textures\":[{\"name\":\"t\",\"texture\":\"t\",\"sampler\":null}]}"
        );
    }

    #[test]
    fn lists_the_module_scope_names() {
        let source = "struct S { a: f32 }\n\
            const k: f32 = 2.0;\n\
            var<private> g: f32;\n\
            fn f(s: S) -> f32 { return s.a * k + g; }\n\
            @compute @workgroup_size(1) fn main() { let x = f(S(1.0)); }";
        let mut names = module_scope_names(source).unwrap();
        names.sort();
        assert_eq!(names, ["S", "f", "g", "k"]);
        assert!(module_scope_names("fn (").is_err());
    }

    #[test]
    fn refuses_what_the_validator_refuses() {
        assert!(write_glsl("fn bad() -> f32 { return 1u; }", Stage::Vertex, "bad").is_err());
    }
}
