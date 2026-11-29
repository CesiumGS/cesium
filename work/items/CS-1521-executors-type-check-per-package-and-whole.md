---
id: CS-1521
title: Executors type-check per package, and whole-repository type checks and builds don't overlap
kind: work
state: planned
created: 2026-11-28
project: CS-199
---

> **Planned** at the owner's word on 2026-11-29 ("yes, both"), after the chief of staff found memory, not CPU, limits the executor cap. The machine has 24 GB of RAM, and it had 10 GB of swap in use with 8 executors.

An executor's heaviest step is `tsc --build` over the whole repository, at 2 to 3 GB. Several executors running it at once, beside a train's suite, push the machine into swap.

## Done when

- Executors type-check the packages their change touches (`tsc -p packages/<name>`, plus the packages that depend on them), not the whole repository. The whole-repository check runs in the train.
- Whole-repository type checks and builds don't overlap: a step counts the ones already running and waits its turn, with no lock and no deadlock.
- `AGENTS.md`'s testing cadence and the briefs say so.
- Measured: an executor round's peak memory before and after, through Dyno if it can measure it, otherwise from the process log, and recorded on this item.
