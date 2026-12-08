//! The stage catalog's CPU forms (this crate's README, section 1): each
//! stage's meaning, in binary64 where it computes, as the reference every
//! GPU executor's kernel is checked against and the CPU path's fallback
//! (`docs/design/styling-pipeline.md`, sections 3.3, 5 and 7). `collide` is
//! CS-1328's.
//!
//! Each stage is written as a GPU kernel will be: a dispatch over elements,
//! items or cells, and a function per invocation. The code between the
//! `// invocation: begin` and `// invocation: end` markers is what a kernel
//! mirrors, and every loop in it is bounded by a constant, with an early
//! `break` (AGENTS.md's GPU safety rules); a test reads this folder and fails
//! on any other loop there. The order of every output is fixed by element
//! index, through prefix sums, never by an atomic's order, so a GPU kernel
//! writes the same records in the same places.

pub mod aggregate;
pub mod emit;
pub mod evaluate;
pub mod generate;
pub mod warp;

/// The most elements a set gives a stage: 2²⁴, as a decoded tile's features
/// (cesium-decoded-tile's `MAX_FEATURES`). So an element's index always
/// fits a `uint32` below `aggregate::NO_ELEMENT`, and a count of elements is
/// exact in `float32`.
pub const MAX_ELEMENTS: usize = 1 << 24;

/// Why a stage was refused. The message names what it refused.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StageError(pub String);

impl std::fmt::Display for StageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for StageError {}

pub(crate) fn refuse<T>(message: String) -> Result<T, StageError> {
    Err(StageError(message))
}

/// A set's elements, as `generate` and `aggregate` read them: positions
/// (`float32`, meters, relative to the set's origin) and each element's
/// feature row.
#[derive(Clone, Copy, Debug)]
pub enum Elements<'a> {
    /// One position per element.
    Points {
        positions: &'a [[f32; 3]],
        rows: &'a [u32],
    },
    /// Polylines: element `e`'s vertices are `positions[starts[e] ..
    /// starts[e + 1]]`, so `starts` has one more entry than there are lines.
    Lines {
        positions: &'a [[f32; 3]],
        starts: &'a [u32],
        rows: &'a [u32],
    },
}

impl Elements<'_> {
    /// Elements in the set.
    pub fn len(&self) -> usize {
        match self {
            Elements::Points { rows, .. } | Elements::Lines { rows, .. } => rows.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    /// Refused, naming it: more than `MAX_ELEMENTS` elements, rows and
    /// positions of other lengths, line starts that aren't one more than the
    /// lines, increasing, within the positions, and a position that isn't
    /// finite.
    pub fn check(&self) -> Result<(), StageError> {
        if self.len() > MAX_ELEMENTS {
            return refuse(format!(
                "a set of {} elements is past the {MAX_ELEMENTS} a stage takes",
                self.len()
            ));
        }
        let (Elements::Points { positions, .. } | Elements::Lines { positions, .. }) = self;
        check_finite(positions)?;
        match self {
            Elements::Points { positions, rows } => {
                if positions.len() != rows.len() {
                    return refuse(format!(
                        "a point set has {} positions and {} rows",
                        positions.len(),
                        rows.len()
                    ));
                }
            }
            Elements::Lines {
                positions,
                starts,
                rows,
            } => {
                if starts.len() != rows.len() + 1 {
                    return refuse(format!(
                        "a line set of {} lines has {} starts, not {}",
                        rows.len(),
                        starts.len(),
                        rows.len() + 1
                    ));
                }
                if starts.windows(2).any(|w| w[0] > w[1])
                    || starts.last().is_some_and(|s| *s as usize > positions.len())
                {
                    return refuse(format!(
                        "a line set's starts don't increase within its {} positions",
                        positions.len()
                    ));
                }
            }
        }
        Ok(())
    }
}

/// Refused, naming the first: a position with a coordinate that isn't
/// finite.
pub(crate) fn check_finite(positions: &[[f32; 3]]) -> Result<(), StageError> {
    match positions
        .iter()
        .position(|p| !p.iter().all(|x| x.is_finite()))
    {
        Some(i) => refuse(format!("position {i} isn't finite: {:?}", positions[i])),
        None => Ok(()),
    }
}

/// The exclusive prefix sum of `counts`, and their total: where each
/// element's outputs start. On a GPU this is the scan's passes, a constant
/// number of them.
pub(crate) fn exclusive_scan(counts: &[u32]) -> (Vec<u64>, u64) {
    let mut out = Vec::with_capacity(counts.len());
    let mut total = 0u64;
    for c in counts {
        out.push(total);
        total += *c as u64;
    }
    (out, total)
}

#[cfg(test)]
mod scan {
    //! Every loop between the invocation markers is `for x in 0..BOUND`, where
    //! `BOUND` is an integer literal or a `const` this crate declares, with no
    //! `while`, `loop`, label or iterator adapter: what a kernel mirrors is
    //! bounded by a constant. The test reads every file in this folder, so a
    //! stage's file can't be left out of the list.

    use std::collections::BTreeSet;
    use std::path::{Path, PathBuf};

    /// Methods that loop inside, which a kernel can't mirror as written.
    const ADAPTERS: [&str; 49] = [
        ".iter(",
        ".iter_mut(",
        ".into_iter(",
        ".map(",
        ".sum(",
        ".product(",
        ".fold(",
        ".windows(",
        ".find(",
        ".for_each(",
        ".zip(",
        ".any(",
        ".all(",
        ".contains(",
        ".chunks(",
        ".chunks_exact(",
        ".enumerate(",
        ".copy_from_slice(",
        ".clone_from_slice(",
        ".fill(",
        ".filter(",
        ".count(",
        ".collect(",
        ".extend(",
        ".position(",
        ".rev(",
        ".step_by(",
        ".take(",
        ".skip(",
        ".flat_map(",
        ".max_by",
        ".min_by",
        ".sort",
        ".retain(",
        ".to_vec(",
        ".repeat(",
        ".binary_search",
        ".eq(",
        ".ne(",
        ".reverse(",
        ".resize(",
        ".concat(",
        ".clone()",
        ".rposition(",
        ".last()",
        ".max()",
        "vec![",
        "== &",
        "!= &",
    ];

    fn src() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src")
    }

    /// The `.rs` files under `dir`, sorted, as (path, text).
    fn files(dir: &Path) -> Vec<(PathBuf, String)> {
        let mut out = Vec::new();
        let mut entries: Vec<PathBuf> = std::fs::read_dir(dir)
            .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
            .map(|e| e.unwrap().path())
            .collect();
        entries.sort();
        for path in entries {
            if path.is_dir() {
                out.extend(files(&path));
            } else if path.extension().is_some_and(|x| x == "rs") {
                let text = std::fs::read_to_string(&path).unwrap();
                out.push((path, text));
            }
        }
        out
    }

    /// The constants a loop may be bounded by, each a count a kernel holds
    /// as a constant too. `NO_ELEMENT` (a sentinel index), `MAX_ELEMENTS` (a
    /// set's size) and any local that shadows a name are not bounds.
    const LOOP_BOUNDS: [&str; 3] = ["MAX_ITEMS_PER_ELEMENT", "MAX_LINE_VERTICES", "MAX_CELLS"];

    fn constants() -> BTreeSet<String> {
        LOOP_BOUNDS.iter().map(|s| s.to_string()).collect()
    }

    /// The name of the function declared on `line`, if it declares one.
    fn fn_name(code: &str) -> Option<String> {
        let w = words(code);
        let i = w.iter().position(|(_, x)| *x == "fn")?;
        w.get(i + 1).map(|(_, x)| x.to_string())
    }

    fn ident(c: char) -> bool {
        c.is_alphanumeric() || c == '_'
    }

    /// The line's code: before any `//`, with string literals' contents
    /// blanked.
    fn code_of(line: &str) -> String {
        let mut out = String::new();
        let mut in_str = false;
        let mut prev = ' ';
        let chars: Vec<char> = line.chars().collect();
        let mut i = 0;
        while i < chars.len() {
            let c = chars[i];
            if !in_str && c == '/' && chars.get(i + 1) == Some(&'/') {
                break;
            }
            if c == '"' && prev != '\\' {
                in_str = !in_str;
                out.push('"');
            } else if !in_str {
                out.push(c);
            }
            prev = if prev == '\\' && c == '\\' { ' ' } else { c };
            i += 1;
        }
        out
    }

    /// The words of `code` with their byte offsets.
    fn words(code: &str) -> Vec<(usize, &str)> {
        let mut out = Vec::new();
        let mut start = None;
        for (i, c) in code.char_indices() {
            match (ident(c), start) {
                (true, None) => start = Some(i),
                (false, Some(s)) => {
                    out.push((s, &code[s..i]));
                    start = None;
                }
                _ => {}
            }
        }
        if let Some(s) = start {
            out.push((s, &code[s..]));
        }
        out
    }

    /// Whether the `for` at `at` in `code` is `for <pattern> in 0..BOUND {`
    /// (or ends the line there), with `BOUND` an integer literal or one of
    /// `constants`.
    fn bounded_for(code: &str, at: usize, constants: &BTreeSet<String>) -> bool {
        let rest = &code[at + 3..];
        let Some(i) = rest.find(" in ") else {
            return false;
        };
        let Some(range) = rest[i + 4..].trim_start().strip_prefix("0..") else {
            return false;
        };
        if range.starts_with('=') {
            return false;
        }
        let bound: String = range.chars().take_while(|c| ident(*c)).collect();
        let after = range[bound.len()..].trim_start();
        let literal = bound.starts_with(|c: char| c.is_ascii_digit());
        (literal || constants.contains(&bound)) && (after.is_empty() || after.starts_with('{'))
    }

    /// The problems in `source`'s invocation regions, and how many regions it has.
    fn problems(name: &str, source: &str, constants: &BTreeSet<String>) -> (Vec<String>, usize) {
        let mut out = Vec::new();
        let mut regions = 0;
        let mut inside = false;
        let mut enclosing: Option<String> = None;
        for (n, line) in source.lines().enumerate() {
            let trimmed = line.trim();
            if !inside && let Some(f) = fn_name(&code_of(line)) {
                enclosing = Some(f);
            }
            if trimmed == "// invocation: begin" {
                inside = true;
                regions += 1;
                continue;
            }
            if trimmed == "// invocation: end" {
                inside = false;
                continue;
            }
            if !inside {
                continue;
            }
            let at = format!("{name}:{}", n + 1);
            let code = code_of(line);
            if let Some(f) = fn_name(&code) {
                enclosing = Some(f);
            }
            let ws = words(&code);
            for (k, (offset, word)) in ws.iter().copied().enumerate() {
                let called = code[offset + word.len()..].trim_start().starts_with('(');
                let declared = k > 0 && ws[k - 1].1 == "fn";
                if called && !declared && enclosing.as_deref() == Some(word) {
                    out.push(format!(
                        "{at}: `{word}` calls itself: recursion in an invocation"
                    ));
                }
                match word {
                    "while" | "loop" => out.push(format!("{at}: `{word}` in an invocation")),
                    "for" if !bounded_for(&code, offset, constants) => out.push(format!(
                        "{at}: a `for` not bounded by a constant: {}",
                        code.trim()
                    )),
                    _ => {}
                }
            }
            // A label, `'name:`, as a loop takes one; a lifetime has no colon.
            let chars: Vec<char> = code.chars().collect();
            for (i, c) in chars.iter().enumerate() {
                if *c != '\'' {
                    continue;
                }
                let name_len = chars[i + 1..].iter().take_while(|c| ident(**c)).count();
                let next = chars.get(i + 1 + name_len).copied();
                let after = chars.get(i + 2 + name_len).copied();
                if name_len > 0 && next == Some(':') && after != Some(':') {
                    out.push(format!("{at}: a labeled loop in an invocation"));
                }
            }
            if ws
                .windows(2)
                .any(|w| matches!(w[0].1, "let" | "mut" | "const") && LOOP_BOUNDS.contains(&w[1].1))
            {
                out.push(format!("{at}: a declaration shadows a loop bound"));
            }
            for adapter in ADAPTERS {
                if code.contains(adapter) {
                    out.push(format!("{at}: `{adapter}` in an invocation"));
                }
            }
        }
        if inside {
            out.push(format!("{name}: an invocation region isn't closed"));
        }
        (out, regions)
    }

    #[test]
    fn every_invocation_loop_is_bounded_by_a_constant() {
        let constants = constants();
        let stages = src().join("stages");
        let mut all = Vec::new();
        let mut names = Vec::new();
        for (path, text) in files(&stages) {
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            let (p, regions) = problems(&name, &text, &constants);
            if name != "mod.rs" {
                assert!(regions > 0, "{name} marks no invocation");
            }
            all.extend(p);
            names.push(name);
        }
        for stage in [
            "aggregate.rs",
            "emit.rs",
            "evaluate.rs",
            "generate.rs",
            "warp.rs",
        ] {
            assert!(
                names.iter().any(|n| n == stage),
                "the scan didn't read {stage}: {names:?}"
            );
        }
        assert!(all.is_empty(), "{}", all.join("\n"));
    }

    #[test]
    fn every_loop_bound_is_a_declared_constant() {
        let declared: String = files(&src())
            .into_iter()
            .map(|(_, t)| t)
            .collect::<Vec<_>>()
            .join("\n");
        for name in LOOP_BOUNDS {
            assert!(
                declared
                    .lines()
                    .any(|l| l.contains("const ") && l.contains(&format!("{name}:"))),
                "{name} isn't a const this crate declares"
            );
        }
    }

    #[test]
    fn the_scan_refuses_recursion() {
        let constants = constants();
        let planted = [
            "fn walk(k: u32) -> u32 {\n// invocation: begin\nlet r = walk(k - 1);\n// invocation: end\nr }",
            "fn walk(k: u32) -> u32 {\n// invocation: begin\nreturn k + walk (k - 1);\n// invocation: end\n}",
            "// invocation: begin\nfn inner(k: u32) -> u32 { inner(k - 1) }\n// invocation: end\n",
        ];
        for source in planted {
            let (p, _) = problems("planted.rs", source, &constants);
            assert!(
                p.iter().any(|m| m.contains("recursion")),
                "the scan missed: {source}: {p:?}"
            );
        }
        let ok =
            "fn a(k: u32) -> u32 {\n// invocation: begin\nlet r = b(k);\n// invocation: end\nr }";
        let (p, _) = problems("ok.rs", ok, &constants);
        assert!(p.is_empty(), "{p:?}");
    }

    #[test]
    fn the_scan_refuses_each_planted_loop() {
        let constants = constants();
        let planted = [
            "while k < n {",
            "while(k < n) {",
            "'outer: for k in 0..MAX_ITEMS_PER_ELEMENT {",
            "'l: loop {",
            "loop {",
            "for k in 0..n {",
            "for k in 0..N {",
            "for k in 0..=MAX_CELLS {",
            "for x in xs.iter() {",
            "if go { for k in 0..n { f(k); } }",
            "let y = if a { 1 } else { 2 }; for k in 1..MAX_CELLS {",
            "out.iter_mut().for_each(|x| *x = 0);",
            "for_all(v.into_iter());",
            "let s = a.zip(b);",
            "let hit = xs.any(|x| x > 0);",
            "let all = xs.all(|x| x > 0);",
            "let hit = slice.contains(&k);",
            "let c = xs.chunks(4);",
            "let e = xs.enumerate();",
            "dst.copy_from_slice(&src[..n]);",
            "let t: f64 = xs.iter().sum();",
            "let m = xs.windows(2);",
            "for k in 0..NO_ELEMENT {",
            "for k in 0..MAX_ELEMENTS {",
            "let n = 4; for k in 0..n {",
            "let i = v.binary_search(&k);",
            "v.reverse();",
            "v.resize(8, 0);",
            "let c = [a, b].concat();",
            "let v = vec![0u32; n];",
            "let w = v.clone();",
            "let same = a == &b[..];",
            "let p = v.iter().rposition(|x| *x == 0);",
            "let l = v.last();",
            "let m = v.max();",
            "let MAX_CELLS = n; for k in 0..MAX_CELLS {",
        ];
        for line in planted {
            let source = format!("// invocation: begin\n{line}\n// invocation: end\n");
            let (p, regions) = problems("planted.rs", &source, &constants);
            assert_eq!(regions, 1);
            assert!(!p.is_empty(), "the scan missed: {line}");
            assert!(p[0].contains("planted.rs:2"), "{p:?}");
        }
        let allowed = [
            "for k in 0..MAX_ITEMS_PER_ELEMENT {",
            "for _ in 0..4 {",
            "for v in 0..MAX_LINE_VERTICES {",
            "let x = a.min(b).clamp(0.0, 1.0); // for each one: while it lasts",
            "let s = format!(\"for k in 0..n while loop\");",
            "fn f<'a>(x: &'a [u32]) -> u32 { x[0] }",
            "let p = crate::inputs::widen(a);",
        ];
        for line in allowed {
            let source = format!("// invocation: begin\n{line}\n// invocation: end\n");
            let (p, _) = problems("allowed.rs", &source, &constants);
            assert!(p.is_empty(), "{line}: {p:?}");
        }
        let (p, _) = problems("open.rs", "// invocation: begin\nlet x = 1;\n", &constants);
        assert_eq!(p, vec!["open.rs: an invocation region isn't closed"]);
    }
}
