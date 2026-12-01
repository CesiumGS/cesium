---
id: CS-1705
title: "Dyno's Docs page opens on a fresh clone and on Windows: its generated data builds on demand, and the export's privacy check runs on Windows"
kind: work
state: planned
created: 2026-11-30
project: CS-389
---

## Done when

- On a fresh clone with no `handbook/generated/` (it's git-ignored), the Docs page opens. `handbook/src/data.ts` no longer fails on a static import of `../generated/data.json`: the page gets its data where the server builds it on the first Docs visit (CS-1145's design), and it shows a "building the figures" state with progress until then, never a console error and a blank page.
- If the build fails, the page says why and how to retry, or which command to run (`node scripts/handbookData.mjs`).
- The export's privacy check (`bench/suite/docsExport.mjs`) runs on Windows. Today it spawns `npx.cmd` without a shell, which Node 24 refuses there. The spawn works on Windows and macOS, and a test covers the command it builds per platform.
- A test runs the Docs page's data path in a fixture with no generated data and checks the page reaches its content. It's checked on the executor's own Dyno server, from a fresh worktree, never 5190.
- The other spawns in the Docs path are read for the same Windows issue, and the report lists each.

## Notes

The owner, 2026-11-30, on the Windows machine (a fresh clone): "also the docs page doesn't seem to open in dyno", then "gives a console error about ../generated/data.json". On the Mac the page opens, because `handbook/generated/data.json` exists from earlier builds. The chief of staff also found the `npx.cmd` spawn while reading the code.

Not decided here: the handbook's content and tabs; the per-item fragments (CS-1411).
