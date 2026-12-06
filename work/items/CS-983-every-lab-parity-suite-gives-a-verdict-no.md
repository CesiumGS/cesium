---
id: CS-983
title: "Every Lab parity suite gives a verdict: no regression against the last accepted run, plus the design's thresholds (CS-979 C)"
kind: work
state: done
created: 2026-11-22
project: CS-199
needs: [CS-979]
claimed_by: orch-11-CS-983
---

> **Committed by the owner (2026-11-22), through CS-979 C.** Source: an outside review of the evidence (2026-11-22). It extends CS-926, which covers only the two pages that already have pass fields.

## Done when

- Every parity suite in `parity/` returns a `pass` for each row and for the suite. It fails when a row regresses against the last accepted run on the same renderer class, beyond the suite's tolerance, or breaks an absolute threshold that `docs/design/parity.md` states.
- A suite with no rows, an error row or a lost device fails. It never reports "ran".
- Each result file records the build that made it: the commit, a dirty flag and the renderer.
- `dyno lab` exits nonzero on any failing suite, and a planted regression shows it.

## Result

Questions for the owner (not decided here):

- Suites red on Apple today under the new verdicts: `models` (the `UnlitTest` rows: FLIP mean and p95 both over the limits, the same on NVIDIA, a `KHR_materials_unlit` drift); `globe` ("San Francisco coast": Jaccard under 0.99); `rayIds` (the page's own failures); and `lod` ("zoom out": `Budgeted` makes requests where `Stepwise` makes none, beyond the tolerance). What should happen to each: fix, move the limit, or mark the row an expected failure?
- An explicit `--accept`, so a person can name a run as the baseline. Until then, "accepted" means the newest clean passing run on the same renderer class.
