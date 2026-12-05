---
id: CS-1820
title: "Merge CS-1781: cesium-runtime's native C interface, with cbindgen 0.29.4 as a pinned build tool"
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: Merge with cbindgen (Recommended): it merges; the header is generated and checked; CS-1813 (CI) and CS-1815 (the Windows run) follow."
answered_at: 2026-12-05T07:45:09Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1781 into main? cesium-runtime gains a C interface for native hosts (crates/c: a static library over the job types and payloads, every export inside a panic guard, versioned interface and payloads, refusals by name) and a generated header, c/cesium_runtime.h, checked against the sources. It comes to you because it adds a build tool: cbindgen =0.29.4 (MPL-2.0), with 37 crates it needs, in tools/cbindgen with its own Cargo.lock, fetched once from crates.io. None of its code is in the library, the header or the WebAssembly module (its bytes are unchanged), and the runtime's own Cargo.lock gains only the new local crate. It also adds npm scripts (runtime:c, and the header step in runtime and runtime:check) to the root package.json.

It is the generator your CS-1779 answer named. An Opus security review found memory safety and panic handling sound (null and alignment checks before every dereference, bounded lengths, results valid until release, all exports guarded, panic=abort refused at compile time) and one Important: the header check and C test weren't in CI and the C test hasn't run on Windows. Those are CS-1813 (the CI step, an owner path) and CS-1815 (the Windows run, on your machine). A scoped Opus re-check found no Important; its Minors are folded (payload fields read through the raw pointer, so a later minor version can add fields safely). Train QQQQ passed the type check and the full suite. The C test ran on macOS arm64 only. Trust widened: a third-party build tool (with build scripts and proc macros) runs on developer machines and, once CS-1813 lands, in CI.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it with cbindgen 0.29.4: It merges; the header is generated and checked; CS-1813 and CS-1815 follow.
- B. B. Merge with a hand-written header: A round replaces cbindgen with a committed header checked by a test, against your CS-1779 answer; then it merges on green.
- C. C. Hold it: Native hosts have no C interface yet.

Recommended: A. Merge it with cbindgen 0.29.4. It is the generator CS-1779 named, pinned with a lock, isolated from every shipped artifact, and reviewed twice.

If unanswered by 2026-12-07T12:00:00Z: C. Hold it.

## Answer

A, in the front matter.
