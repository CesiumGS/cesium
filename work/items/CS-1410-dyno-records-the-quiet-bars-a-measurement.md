---
id: CS-1410
title: Dyno records the quiet bars a measurement waited for, and its verdict says when it was measured on a busy machine
kind: work
state: done
created: 2026-11-25
project: CS-389
needs: [CS-1408]
claimed_by: orch-11-CS-1410
---

> **Committed through the owner's CS-1408 (2026-11-25):** cold-start numbers under loosened quiet bars are "stated as such". Relayed by orch-11: today only a run's note and tag say so, not Dyno's verdict.

## Done when

- Each measurement records the quiet bars it waited for (foreground CPU, GPU and background, with where each came from: default, `DYNO_QUIET_FOREGROUND`, `DYNO_QUIET_GPU`).
- Whenever any bar is above its default, the verdict text says "measured on a busy machine", with the bars, in the CLI, the result JSON and Dyno's views (tested).
- When any quiet bar is above its default, Dyno's own first-frame budget becomes a recorded warning instead of stopping the run, so the engine's cold-start is still measured (the owner, 2026-11-25: "Warn, don't stop"). Under default bars it stays a hard stop (tested both ways).
