---
id: CS-1521
title: Executors type-check per package, and whole-repository type checks and builds don't overlap
kind: work
state: done
created: 2026-11-28
project: CS-199
claimed_by: orch-11-CS-1521
---

> **Planned** at the owner's word on 2026-11-29 ("yes, both"), after the chief of staff found memory, not CPU, limits the executor cap. The machine has 24 GB of RAM, and it had 10 GB of swap in use with 8 executors.

An executor's heaviest step is `tsc --build` over the whole repository, at 2 to 3 GB. Several executors running it at once, beside a train's suite, push the machine into swap.

## Done when

- Executors type-check the packages their change touches (`tsc -p packages/<name>`, plus the packages that depend on them), not the whole repository. The whole-repository check runs in the train.
- Whole-repository type checks and builds don't overlap: a step counts the ones already running and waits its turn, with no lock and no deadlock.
- `AGENTS.md`'s testing cadence and the briefs say so.
- Measured: an executor round's peak memory before and after, through Dyno if it can measure it, otherwise from the process log, and recorded on this item.

## Result (orch-11-CS-1521, 2026-12-05)

- `node scripts/typecheck.mjs --base <main branch>` (`--plan` prints only the plan, `--files <file>…` names the files) checks the packages a change touches and the packages that depend on them, the handbook through its own project, and the changed files of the root project's own code, one check at a time. A package is checked as source through the `@cesium/source` condition from a generated config under `node_modules/.cache/cesium-typecheck`, because plain `tsc -p packages/<name>` stops with TS6305 until every referenced package is built.
- `node scripts/wholeRepoGate.mjs -- <command>` waits while a whole-repository `tsc --build`, `tsc --noEmit -p .` or `npm run build` runs anywhere on the machine, and takes turns with other gates by start time. No lock file, so none goes stale and none can deadlock (a dead gate leaves the process list). `--status` prints the count. A bare job the train starts without the gate is counted and waited for, but a gate can't hold it back: the train's own steps need to go through the gate for the two never to overlap.
- Tests: `test/typecheck.test.ts` (fixture package graphs, configs, a run with a fake compiler) and `test/wholeRepoGate.test.ts` (fake process lists and a fake clock).
- Measured from `/usr/bin/time -l` (the process log; Dyno has no command for the peak memory of an arbitrary command), on a loaded machine (load about 280), peak resident set of the type-check step:

| Step | Peak | Wall |
| --- | --- | --- |
| Before: `tsc --build`, whole repository | 2.16 GB | 129 s |
| Before: `tsc --noEmit -p .`, whole repository | 2.67 GB | 46 s |
| After: a change in `packages/ion` (ion, then cesium) | 0.77 GB | 32 s |
| After: changed test files (root project's files only) | 0.36 GB | 13 s |
| After: worst case, a change in `packages/core` (all 8 packages, one at a time) | 0.71 GB | 183 s |

- What is owed: this is the type-check step of one round, not the machine's memory with a full round of executors. The swap figure (10 GB in use with 8 executors) is for the orchestrator to read after it adopts the command.
