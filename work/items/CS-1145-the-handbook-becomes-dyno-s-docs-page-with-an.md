---
id: CS-1145
title: The handbook becomes Dyno's Docs page, with an export to one self-contained page on demand
kind: work
state: done
created: 2026-11-23
project: CS-389
needs: [CS-1027, CS-1144]
claimed_by: orch-11-CS-1145
---

> **Committed by the owner (2026-11-23):** "move the handbook into dyno, the static html generation thing hasn't been useful, so i'd rather have it as a docs page in dyno itself", and CS-1144 C for outside readers.

## Done when

- The handbook's tabs render as a Docs page in Dyno's rail, with the same content and the generated figures read from the same sources (`api/surface.txt`, the import-boundary test, `scripts/checkBundle.mjs`, the library build, `bench/results` and pinned runs).
- The Docs page can export one self-contained HTML page on demand, for outside readers, with nothing private in it (`hitld publish check` on the export).
- The always-on static build (`npm run handbook`) and the handbook server on 5199 are retired. The owner's 5199 server is stopped only after the owner agrees.
- AGENTS.md's handbook section, `handbook/DESIGN.md`, the launch configs and the skills describe the new home. AGENTS.md is an owner path.
- It's checked in both themes, at 380 px wide, by keyboard, with reduced motion and a clean console.

Needs CS-1411 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The Docs page assembles tabs; CS-1411 splits tabs into per-item fragments, whose byte-for-byte check targets the build CS-1145 retires.

## Note (2026-11-30, runs before CS-1411)

The owner, 2026-11-30, asked which item moves the handbook into Dyno and wants it in the next bundle. Asked how CS-1145 and CS-1411 should run, the owner chose "CS-1145 now, 1411 after (Recommended)": "Drop CS-1145's need on CS-1411; CS-1145 runs at the next free slot beside CS-1461, and CS-1411 is rescoped to fragments in the Docs page, after the pause." So this item no longer needs CS-1411, and CS-1411 needs this item.

Not decided here: per-item fragments for handbook updates (CS-1411, after this item).

## Note (2026-12-01, the owner's answers)

The owner answered two questions from this branch's report on 2026-12-01.

- The public export: "Light export", leaving the recorded reel out. The measured values stay in it (the owner didn't choose verdicts in words).
- CI's handbook job: "let's just ditch the reel concept. in dyno it can show a live viewer, and in the export, a screenshot and explanation of how to run dyno is fine".

So the reel is removed from the handbook. In Dyno's Docs page a live viewer takes its place, and the export carries a screenshot and a short explanation of how to run Dyno. CS-544 (the reel in the served handbook) is dropped on main for that reason.
