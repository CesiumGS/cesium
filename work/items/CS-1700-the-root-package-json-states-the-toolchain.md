---
id: CS-1700
title: "The root package.json states the toolchain: engines.node for Node 24 and engines.pnpm for 11.12.0 or later, checked at install"
kind: work
state: planned
created: 2026-11-30
project: CS-609
---

## Done when

- The root `package.json`'s `engines.node` matches AGENTS.md's Node 24 (`>=24`), not today's `>=22.17.0`, and `engines.pnpm` is `>=11.12.0`. `packageManager` keeps its exact pin and hash for corepack.
- An install with an older pnpm, or on an older Node, stops with a message that names the version it needs and how to get it (`corepack enable pnpm`, or `npm install --global pnpm@11.12.0`), through pnpm's `engineStrict` or a check of our own. A test plants each mismatch.
- The packages' own `engines` fields agree with the root's, or the item says why one differs, since the packed set's `engines` are what a host's install reads.
- AGENTS.md's toolchain line and `docs/hosts/packed-builds.md` say the same versions.

## Notes

The owner, 2026-11-30, after a Windows clone's `corepack pnpm install` failed with `@cesium/dyno` not found: "shouldn't the repo specify a minimum pnpm version or something? like it does for node?" The owner answered "Yes, file it". The repository pins pnpm exactly through `packageManager`, but has no `engines.pnpm`, and `engines.node` (`>=22.17.0`) disagrees with AGENTS.md's Node 24.

Related: CS-361 (CI runs the suite on the Node version `engines` declares).

Not decided here: the install error itself, most likely leftover folders in that clone that pnpm read as workspace packages (not yet confirmed); the toolchain was already right there.
