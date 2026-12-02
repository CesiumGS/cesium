---
id: CS-1700
title: "The root package.json states the toolchain: engines.node for Node 24 and engines.pnpm for 11.12.0 or later, checked at install"
kind: work
state: done
created: 2026-11-30
project: CS-609
claimed_by: orch-11-CS-1700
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

The owner, 2026-12-02, answered CS-1726: "A: pnpm stops, Node warns (Recommended): Nothing that works today breaks; an old pnpm is refused; Node below 24.15 or 25 gets a warning." So the root has `engines.pnpm` `>=11.12.0` (pnpm refuses an older pnpm by itself) and `engines.node` `>=24.15`, where the dependencies' own ranges start, and no `engineStrict`: it would also hold every dependency to its own range and refuse Node 25. The packages' `engines` stay at `>=24`, and the done-when's "stops" for an older Node is a warning by this decision.
