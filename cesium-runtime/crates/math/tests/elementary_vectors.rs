//! The elementary functions against CORE-MATH (CS-1414's answer: bit for bit on the
//! CPU through pxfm, with CORE-MATH as the test oracle).
//!
//! `vectors/math.txt` holds, for each function in `src/elementary.rs`, inputs and
//! CORE-MATH 1.4.0's correctly rounded result, and, where this crate's module
//! gives anything else, what it gives. This test checks a native build
//! against that record; `scripts/math-vectors.mjs` checks a WebAssembly build
//! against the same record, so the two builds agree bit for bit at these
//! vectors, and only there: pxfm's arithmetic differs between targets
//! (`src/elementary.rs`). The seeded cross-build record
//! (`tests/seeded_record.rs`) covers x86_64. A NaN matches any NaN
//! (WebAssembly doesn't fix NaN bits).
//!
//! Where the module differs from CORE-MATH, the function must be one whose
//! difference is known and written down (`KNOWN`), so a new pxfm release or a
//! change here can't move a result silently.

use cesium_math::elementary as math;

/// Functions allowed to differ from CORE-MATH, and why.
const KNOWN: [(&str, &str); 2] = [
    (
        "hypot",
        "pxfm 0.1.30 rounds one unit the wrong way on some ordinary inputs (its issue 98)",
    ),
    (
        "pow",
        "pxfm 0.1.30 misrounds results below 2^-1022 through its exp10 (its issue 97), e.g. pow(10, -308)",
    ),
];

const HEADER: &str = "\
# cesium-runtime's math vectors (src/elementary.rs; tests/elementary_vectors.rs; scripts/math-vectors.mjs).
# Inputs and CORE-MATH 1.4.0's results written by vectors/generate.rs (with pxfm 0.1.30);
# the fifth column, where present, is what this crate's math module gives instead (tests/elementary_vectors.rs).
# Each line: function, x, y (or -), CORE-MATH's result, and the module's where it differs; binary64 bits in hex.
";

fn bits(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("not hex: {h}")))
}

fn same(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan())
}

#[test]
fn agrees_with_the_record_and_differs_from_core_math_only_where_known() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/math.txt");
    let text = std::fs::read_to_string(path).unwrap();
    let write = std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some();
    let mut rewritten = String::from(HEADER);
    let mut problems = Vec::new();
    let mut checked = 0usize;
    let mut differs: Vec<(String, usize)> = Vec::new();
    for line in text
        .lines()
        .filter(|l| !l.starts_with('#') && !l.is_empty())
    {
        let parts: Vec<&str> = line.split(' ').collect();
        let (name, x) = (parts[0], bits(parts[1]));
        let y = if parts[2] == "-" { 0.0 } else { bits(parts[2]) };
        let oracle = bits(parts[3]);
        let f = math::by_name(name).unwrap_or_else(|| panic!("no function '{name}'"));
        let got = f(x, y);
        checked += 1;
        let base = parts[..4].join(" ");
        if same(got, oracle) {
            rewritten.push_str(&format!("{base}\n"));
        } else {
            rewritten.push_str(&format!("{base} {:016x}\n", got.to_bits()));
            match differs.iter_mut().find(|(n, _)| n == name) {
                Some((_, count)) => *count += 1,
                None => differs.push((name.to_string(), 1)),
            }
            if !KNOWN.iter().any(|(n, _)| *n == name) {
                problems.push(format!(
                    "{line}: {name} gives {got:e}, CORE-MATH {oracle:e}, and no difference is known"
                ));
            }
        }
        let recorded = parts.get(4).map_or(oracle, |h| bits(h));
        if !write && !same(got, recorded) {
            problems.push(format!(
                "{line}: {name} gives {:016x}, the record {:016x}",
                got.to_bits(),
                recorded.to_bits()
            ));
        }
    }
    if write {
        std::fs::write(path, &rewritten).unwrap();
    }
    assert!(checked > 4000, "only {checked} vectors");
    assert!(problems.is_empty(), "{}", problems.join("\n"));
    // Every function the module has is in the vectors.
    for name in math::NAMES {
        assert!(
            text.lines().any(|l| l.starts_with(&format!("{name} "))),
            "no vectors for {name}"
        );
    }
    eprintln!("{checked} vectors; differs from CORE-MATH: {differs:?}");
}
