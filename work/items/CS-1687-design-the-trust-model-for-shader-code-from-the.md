---
id: CS-1687
title: "Design: the trust model for shader code from the host and its plugins: GPU time per stage, what a stage may read, output integrity, and our checks' own correctness"
kind: work
state: planned
created: 2026-11-30
project: CS-10
---

## Done when

- **The threat model,** in `docs/design/`, extending `wgsl-input.md` section 4 and `trust-boundary.md`: who supplies shader code (the engine, cesium-runtime's writer, the host, and a host's third-party plugins and Slang modules), what each may do, and what each check protects against. It says plainly that the validator is a robustness guard for the host's own code, not a security boundary, and where the real boundaries are (content never carries shader code, CS-1671 A; generated code is validated, CS-1686 A).
- **GPU time.** Bounded work can still exceed the operating system's GPU watchdog (Windows' timeout detection and recovery, about 2 seconds) and reset the device for every application. Options with a recommendation for a cost estimate per stage at validation, splitting or limiting large draws for costly stages, measuring stages with timestamp queries and suspending one that runs long, and how often a stage may lose the device before it stays off. Measured in Dyno where a number decides it, with run IDs.
- **What a stage may read.** For a host that loads third-party plugins or Slang modules: whether a stage sees only its own declared data, or shared tables (bindless arrays, every feature's state columns) through the seams; and whether plugins need isolation from each other and from the host's data.
- **Output integrity.** What the engine can and can't promise when valid code draws wrong values (hidden features, misleading colors), and what the inspector and `view.support` show about which stage drew what.
- **The checks' own correctness.** Fuzzing and planted cases for the loop and index checks (checks 4 and 5) over naga's IR, beside CS-1452's fuzzing of the checking reader, and how a naga upgrade is checked.
- **Lifted loops.** What `allowUnboundedLoops` risks for the host's own code, given recovery from a lost device (CS-1645).
- **Driver and compiler bugs.** What the engine can do when valid WGSL hangs a driver's compiler or crashes a driver: a compile timeout, a per-stage denylist, reporting.
- Options with recommendations; decisions come back as decision items for the owner, and the note settles none of them. CS-58 (the validator) builds to its answers.

## Notes

The owner, 2026-11-30: "we need to think more carefully about custom shader inputs from slang to wgsl and the trust model there...i assume the validator can't catch all security holes". Asked whether to file it, the owner chose "File it; CS-58 waits (Recommended)": "An Opus design after the pause; CS-58 needs it, so the validator is built to the model rather than reworked."

Not decided here:

- Shader trust for fetched content (CS-1587, narrowed to refusing content WGSL under CS-1671 A).
- The declarative styling language (CS-1672).
- Recovery from a lost device itself (CS-1645).
- Credentials and the request path (CS-1585, CS-1626).
