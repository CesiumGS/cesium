---
id: CS-401
title: Lab pages and their results in the store
kind: work
state: planned
created: 2026-11-13
project: CS-389
needs: [CS-390, CS-394]
---

One registry for Lab and `bench/run.mjs`, which fixes the six broken commands. Lab scenes in group D. Lab's "Run and record" records a `lab` run. Spikes' checks recorded.

## Done when

Every id Lab shows runs headless. `run --scenes globe-parity` records FLIP per view. A recorded Lab run shows in Runs.

## Files

`bench/run.mjs`, `lab/pages.ts`, `lab/harness.ts`, `views/Lab.tsx`, `cli.mjs`, `manifest.mjs`

## Plan

`docs/superpowers/plans/2026-11-13-dyno-dev-harness.md`, its milestone table.

## Note (2026-11-22)

CS-900's instrument, the USD reader comparison, also writes Lab runs. They move into the results store with this item.

## Note (2026-12-05, runs lost with worktrees)

Runs that `dyno measure start lab <page>` starts for a Lab page write their record into the worktree's gitignored `bench/results`, not into Dyno's store, so `dyno result show` can't find them. They are lost when the worktree is removed: CS-1794's cited run 2026-12-05T07-37-19-104Z-apple-metal-3 went that way, and no copy survives (the figures in CS-1794's report stand). As a stopgap the orchestrator's merge and worktree-removal scripts copy a worktree's run files into the main checkout's `bench/results` first, and CS-1836's run 2026-12-05T09-34-50-017Z-apple-metal-3 was saved that way. Done when here includes: a Lab run that Dyno's measure starts lands in Dyno's store, where `dyno result show` finds it, whatever checkout started it.
