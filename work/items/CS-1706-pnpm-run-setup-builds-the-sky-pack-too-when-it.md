---
id: CS-1706
title: pnpm run setup builds the sky pack too, when it's missing or out of date, so a fresh machine needs one command
kind: work
state: done
created: 2026-11-30
project: CS-189
claimed_by: orch-11-CS-1706
---

## Done when

- `scripts/setup.mjs` runs the sky pack's fetch and build (`scripts/skyPack.mjs fetch`, then `build`, with the default recipe) when the local pack is missing or older than its recipe's format. When the pack is current, it reports that, as today.
- A flag skips it (for example `--no-sky`), and setup's usage line and the README's Setup section say so.
- Nothing about distribution changes: the pack stays in the sky store outside the repository, its manifest keeps `distributable: false`, and the build guard (`scripts/build/vitePluginSkyPack.ts`) still refuses it. Setup's output names the sources it fetched and says the pack is for local use only.
- A failed sky fetch (no network, a source that moved) is a warning naming the step and the command to retry, and setup's other steps still finish.
- It works on Windows and macOS. Paths come from the store's helpers, and there are no shell commands.

## Notes

The owner, 2026-11-30, after asking why the sky pack isn't built by setup like the other downloaded data: "Yes, in setup (Recommended)". The records give no legal reason it was separate. The owner's 2026-11-08 rules (local only, `distributable` false, refused by builds) stay as they are.

Not decided here: the legal review of reference and sky data (CS-250); which recipe is the default.
