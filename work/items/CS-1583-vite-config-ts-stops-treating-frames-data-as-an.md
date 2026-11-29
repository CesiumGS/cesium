---
id: CS-1583
title: vite.config.ts stops treating FRAMES_DATA as an include switch
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-1480]
---

> **Planned** from CS-1480's round 3 report, relayed by orch-11 on 2026-11-29.

CS-1480's gate chooses data tests by `DATA_PATHS` and sets no `FRAMES_DATA`: `FRAMES_DATA` only says where the setup store is. `vite.config.ts` still treats `FRAMES_DATA` as a switch that includes `test/data` (from CS-1479's config), so the two disagree.

## Done when

- `vite.config.ts` includes `test/data` by the project or command that asks for it (`test:data`), not by whether `FRAMES_DATA` is set.
- `npm test` with `FRAMES_DATA` set runs no data tests; `npm run test:data` runs them and fails clearly when the store is missing.
- `AGENTS.md`'s testing section and `test/projects.ts` say the same.
