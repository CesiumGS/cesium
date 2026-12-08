//! The reviewed dependency tree (README.md, "The outside pieces"), held to
//! the lock: a version that moves, a crate that joins, or one of harfrust's
//! optional features switched on fails here, so the review is redone first
//! (CS-1792: adding or widening a crate is the owner's merge).

const MANIFEST: &str = include_str!("../Cargo.toml");
const LOCK: &str = include_str!("../../../Cargo.lock");

/// Every crate under cesium-text that the module or its build runs, at the
/// version the README's review read.
const REVIEWED: &[(&str, &str)] = &[
    ("harfrust", "0.16.2"),
    ("read-fonts", "0.47.0"),
    ("font-types", "0.12.7"),
    ("bytemuck", "1.25.2"),
    ("bytemuck_derive", "1.12.1"),
    ("smallvec", "1.16.6"),
    ("yoke", "0.8.4"),
    ("yoke-derive", "0.8.4"),
    ("zerofrom", "0.1.8"),
    ("zerofrom-derive", "0.1.8"),
    ("stable_deref_trait", "1.2.1"),
    ("synstructure", "0.14.0"),
    ("once_cell", "1.21.4"),
    ("foldhash", "0.2.0"),
    ("bitflags", "2.13.2"),
    ("syn", "3.0.10"),
    ("quote", "1.0.47"),
    ("proc-macro2", "1.0.107"),
    ("unicode-ident", "1.0.27"),
];

/// The lock's packages as (name, version, its dependencies). A dependency is
/// its name, or its name and version when the lock holds two versions of it.
fn packages() -> Vec<(String, String, Vec<String>)> {
    LOCK.split("[[package]]")
        .skip(1)
        .map(|block| {
            let field = |key: &str| {
                block
                    .lines()
                    .find_map(|l| {
                        l.strip_prefix(key)?
                            .strip_prefix(" = \"")?
                            .strip_suffix('"')
                    })
                    .unwrap_or_default()
                    .to_owned()
            };
            let deps = block
                .split("dependencies = [")
                .nth(1)
                .map(|rest| {
                    rest.lines()
                        .take_while(|l| !l.starts_with(']'))
                        .filter_map(|l| {
                            l.trim()
                                .trim_end_matches(',')
                                .strip_prefix('"')?
                                .strip_suffix('"')
                        })
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default();
            (field("name"), field("version"), deps)
        })
        .collect()
}

#[test]
fn harfrust_is_pinned_with_its_default_features_off_and_std_alone() {
    let line = MANIFEST
        .lines()
        .find(|l| l.starts_with("harfrust"))
        .unwrap();
    assert_eq!(
        line,
        r#"harfrust = { version = "=0.16.2", default-features = false, features = ["std"] }"#
    );
}

#[test]
fn no_optional_piece_of_harfrust_is_in_the_lock() {
    // `wasm` brings wasmi, which runs shaper code a font carries; `icu`
    // brings ICU4X's normalizer and properties; `libm` brings core_maths and
    // spin. None is reviewed, and none may come in.
    let names: Vec<String> = packages().into_iter().map(|(n, _, _)| n).collect();
    for banned in [
        "wasmi",
        "icu_normalizer",
        "icu_properties",
        "core_maths",
        "spin",
    ] {
        assert!(
            !names.iter().any(|n| n == banned),
            "{banned} is in the lock"
        );
    }
}

#[test]
fn every_crate_under_cesium_text_is_one_the_review_read_at_its_version() {
    let all = packages();
    // Walk the lock from cesium-text, through every dependency. A crate is
    // its name and version, so a second version of a reviewed crate is a
    // crate of its own, and must be reviewed at that version too.
    let mut seen: Vec<(String, String)> = Vec::new();
    let mut stack = vec!["cesium-text".to_owned()];
    while let Some(dep) = stack.pop() {
        let (name, pinned) = dep
            .split_once(' ')
            .map_or((dep.as_str(), None), |(n, v)| (n, Some(v)));
        let (name, version, deps) = all
            .iter()
            .find(|(n, v, _)| n == name && pinned.is_none_or(|p| p == v))
            .unwrap_or_else(|| panic!("{dep} isn't in the lock"));
        let key = (name.clone(), version.clone());
        if seen.contains(&key) {
            continue;
        }
        if name != "cesium-text" {
            assert!(
                REVIEWED.contains(&(name.as_str(), version.as_str())),
                "{name} {version} is under cesium-text but not in the review at that version"
            );
        }
        stack.extend(deps.iter().cloned());
        seen.push(key);
    }
    // And the review names nothing that isn't there, at its version.
    for (name, version) in REVIEWED {
        assert!(
            seen.iter().any(|(n, v)| n == name && v == version),
            "{name} {version} is reviewed but no longer used"
        );
    }
}
