//! Every module the style tree's WGSL writer wrote for its readback cases
//! (`crates/style-tree/readback/modules.wgsl`, kept current by that crate's
//! own test) through naga and the checks a writer's output must pass
//! (`docs/design/wgsl-input.md`, section 4.2; CS-1686 A: the run-time
//! validation is a second line, and the writer's tests still run every
//! output through the checks).
//!
//! CS-58 builds the checks themselves, for any page or content WGSL: loop
//! bounds counted through nested loops and calls, and every dynamic index's
//! allowed shapes. Until then this test holds the writer to the narrower
//! shape it promises, which passes those checks:
//!
//! 1. naga parses and validates it, every flag on, no optional capability.
//! 2. No loop at all (check 4 has nothing to count).
//! 3. Every dynamic index is into a global's runtime-sized array and has the
//!    form `min(i, arrayLength(&same_global) - 1u)` (check 5's second form).
//! 4. No atomics, barriers or workgroup memory, and no storage written
//!    anywhere but the readback kernel's own output (check 6).
//!
//! It reads the file at a path inside this workspace, so the shader crate
//! still depends on no other crate here.

use naga::{
    AddressSpace, BinaryOperator, Block, Expression, Function, Literal, MathFunction, Module,
    Statement,
    valid::{Capabilities, ValidationFlags, Validator},
};

const MODULES: &str = include_str!("../../style-tree/readback/modules.wgsl");

/// The modules, by the name on each `// ==== ` line.
fn modules() -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for line in MODULES.lines() {
        if let Some(name) = line.strip_prefix("// ==== ") {
            out.push((name.to_string(), String::new()));
        } else if let Some((_, text)) = out.last_mut() {
            text.push_str(line);
            text.push('\n');
        }
    }
    out
}

/// Every statement in `block`, nested ones included.
fn walk<'a>(block: &'a Block, out: &mut Vec<&'a Statement>) {
    for s in block.iter() {
        out.push(s);
        match s {
            Statement::Block(b) => walk(b, out),
            Statement::If { accept, reject, .. } => {
                walk(accept, out);
                walk(reject, out);
            }
            Statement::Switch { cases, .. } => {
                for c in cases {
                    walk(&c.body, out);
                }
            }
            Statement::Loop {
                body, continuing, ..
            } => {
                walk(body, out);
                walk(continuing, out);
            }
            _ => {}
        }
    }
}

/// Why `f` breaks the writer's shape, if it does. `may_write` names the one
/// global it may store to (the readback kernel's output).
fn problems(
    module: &Module,
    f: &Function,
    may_write: Option<naga::Handle<naga::GlobalVariable>>,
) -> Vec<String> {
    let name = f.name.clone().unwrap_or_else(|| "(entry)".into());
    let mut out = Vec::new();
    let mut statements = Vec::new();
    walk(&f.body, &mut statements);
    for s in statements {
        match s {
            Statement::Loop { .. } => out.push(format!("{name}: a loop")),
            Statement::Atomic { .. }
            | Statement::ControlBarrier(_)
            | Statement::MemoryBarrier(_) => out.push(format!("{name}: an atomic or a barrier")),
            Statement::WorkGroupUniformLoad { .. } => out.push(format!("{name}: workgroup memory")),
            Statement::ImageStore { .. } => out.push(format!("{name}: a texture write")),
            Statement::Store { pointer, .. } => {
                let target = match f.expressions[*pointer] {
                    Expression::Access { base, .. } | Expression::AccessIndex { base, .. } => base,
                    _ => *pointer,
                };
                // A function's own locals are fine (naga lowers `&&` and `||`
                // to a local and a store); a global is the kernel's output only.
                match f.expressions[target] {
                    Expression::LocalVariable(_) => {}
                    Expression::GlobalVariable(g) if Some(g) == may_write => {}
                    _ => out.push(format!(
                        "{name}: a store to a global other than the kernel's output"
                    )),
                }
            }
            _ => {}
        }
    }
    for (_, e) in f.expressions.iter() {
        let Expression::Access { base, index } = e else {
            continue;
        };
        let global = match f.expressions[*base] {
            Expression::GlobalVariable(g) => g,
            _ => {
                out.push(format!(
                    "{name}: a dynamic index into something other than a global's array"
                ));
                continue;
            }
        };
        let clamped = match &f.expressions[*index] {
            Expression::Math {
                fun: MathFunction::Min,
                arg1: Some(bound),
                ..
            } => match &f.expressions[*bound] {
                Expression::Binary {
                    op: BinaryOperator::Subtract,
                    left,
                    right,
                } => {
                    let same = matches!(f.expressions[*left], Expression::ArrayLength(p)
                        if matches!(f.expressions[p], Expression::GlobalVariable(g) if g == global));
                    let one = matches!(f.expressions[*right], Expression::Literal(Literal::U32(1)));
                    same && one
                }
                _ => false,
            },
            _ => false,
        };
        if !clamped {
            let g = module.global_variables[global]
                .name
                .clone()
                .unwrap_or_default();
            out.push(format!(
                "{name}: an index into '{g}' that isn't min(i, arrayLength(&{g}) - 1u)"
            ));
        }
    }
    for (_, v) in module.global_variables.iter() {
        if v.space == AddressSpace::WorkGroup {
            out.push(format!(
                "workgroup memory: '{}'",
                v.name.clone().unwrap_or_default()
            ));
        }
    }
    out
}

fn check(name: &str, source: &str) -> Vec<String> {
    let module = match naga::front::wgsl::parse_str(source) {
        Ok(m) => m,
        Err(e) => return vec![format!("{name}: parse: {}", e.emit_to_string(source))],
    };
    if let Err(e) = Validator::new(ValidationFlags::all(), Capabilities::empty()).validate(&module)
    {
        return vec![format!("{name}: validate: {}", e.emit_to_string(source))];
    }
    let output = module
        .global_variables
        .iter()
        .find(|(_, v)| v.name.as_deref().is_some_and(|n| n.ends_with("k_out")))
        .map(|(h, _)| h);
    let mut out = Vec::new();
    for (_, f) in module.functions.iter() {
        out.extend(
            problems(&module, f, None)
                .into_iter()
                .map(|p| format!("{name}: {p}")),
        );
    }
    for e in &module.entry_points {
        out.extend(
            problems(&module, &e.function, output)
                .into_iter()
                .map(|p| format!("{name}: {p}")),
        );
    }
    out
}

#[test]
fn every_writer_output_passes_naga_and_the_checks() {
    let modules = modules();
    assert!(modules.len() > 50, "only {} modules", modules.len());
    let problems: Vec<String> = modules
        .iter()
        .flat_map(|(name, source)| check(name, source))
        .collect();
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn the_checks_refuse_a_loop_and_an_unclamped_index() {
    let unclamped = "@group(0) @binding(0) var<storage, read> t: array<f32>;\n\
                     fn f(i: u32) -> f32 { return t[i]; }";
    assert!(
        check("unclamped", unclamped)
            .iter()
            .any(|p| p.contains("isn't min(i"))
    );
    let other = "@group(0) @binding(0) var<storage, read> t: array<f32>;\n\
                 @group(0) @binding(1) var<storage, read> u: array<f32>;\n\
                 fn f(i: u32) -> f32 { return t[min(i, arrayLength(&u) - 1u)]; }";
    assert!(
        check("another table's length", other)
            .iter()
            .any(|p| p.contains("'t'"))
    );
    let looped = "fn f(n: u32) -> u32 { var s = 0u; for (var i = 0u; i < 4u; i++) { s += i; } return s + n; }";
    assert!(check("loop", looped).iter().any(|p| p.contains("a loop")));
    let writes = "@group(0) @binding(0) var<storage, read_write> t: array<f32>;\n\
                  fn f(i: u32) { t[min(i, arrayLength(&t) - 1u)] = 1.0; }";
    assert!(check("write", writes).iter().any(|p| p.contains("a store")));
    let fine = "@group(0) @binding(0) var<storage, read> t: array<f32>;\n\
                fn f(i: u32) -> f32 { return t[min(i, arrayLength(&t) - 1u)]; }";
    assert_eq!(check("fine", fine), Vec::<String>::new());
}
