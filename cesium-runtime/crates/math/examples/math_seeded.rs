//! The math crate's seeded cross-build check, natively (CS-1812): prints
//! `src/seeded.rs`'s lines or digests, for `scripts/math-cross-build.mjs` and
//! `tests/seeded_record.rs`'s comparison by eye.
//!
//!   cargo run --release -p cesium-math --example math_seeded -- full [seed] [count]
//!   cargo run --release -p cesium-math --example math_seeded -- digests [seed] [count]
//!
//! The seed is hex; the defaults are the committed record's. A line on
//! standard error says which build this is and, on x86, which arithmetic
//! pxfm chooses on this CPU (its fused multiply-add is the hardware's only
//! where the build has it, and a few functions choose at run time).

use cesium_math::seeded;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mode = args.first().map(String::as_str).unwrap_or("digests");
    let seed = args
        .get(1)
        .map(|s| u64::from_str_radix(s.trim_start_matches("0x"), 16).expect("a hex seed"))
        .unwrap_or(seeded::SEED);
    let count = args
        .get(2)
        .map(|s| s.parse().expect("a count"))
        .unwrap_or(seeded::COUNT);

    eprintln!("{}", build_description());
    match mode {
        "full" => print!("{}", seeded::render(seed, count)),
        "digests" => print!("{}", seeded::digests(seed, count)),
        other => {
            eprintln!("math_seeded: unknown mode '{other}' (full or digests)");
            std::process::exit(2);
        }
    }
}

/// The build's architecture, and what decides pxfm's arithmetic.
fn build_description() -> String {
    #[allow(unused_mut)]
    let mut text = format!(
        "math_seeded: {} {}, build-time x86 fma {}",
        std::env::consts::ARCH,
        std::env::consts::OS,
        cfg!(target_feature = "fma")
    );
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        text.push_str(&format!(
            ", run-time avx {}, fma {}",
            std::arch::is_x86_feature_detected!("avx"),
            std::arch::is_x86_feature_detected!("fma")
        ));
    }
    text
}
