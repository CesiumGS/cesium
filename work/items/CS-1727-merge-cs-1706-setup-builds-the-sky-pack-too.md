---
id: CS-1727
title: Merge CS-1706, setup builds the sky pack too
kind: decision
state: done
created: 2026-12-01
project: CS-189
decider: owner
answer: "A. A. Merge it: It merges once its train is green; setup builds the sky pack, and CI's data job skips it."
answered_at: 2026-12-02T06:55:17Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1706 into main? As you chose ("Yes, in setup", and both in this bundle), `npm run setup` now builds the local sky pack when it's missing or out of date, so a fresh clone needs only install plus setup; `--no-sky` skips it. The pack stays in the store outside the repository, stays `distributable: false`, and the build guard still refuses it; setup names the sources and says the pack is for local use only. A failed sky fetch or build is a warning naming the step and the retry command (`npm run sky -- build`), and setup's other steps still finish. It comes to you because it also changes CI: the data job in .github/workflows/ci.yml now runs `npm run setup -- --no-sky`, so CI keeps today's behavior and doesn't fetch the pack's 220 MB.

A Sonnet review's one Important (an empty changeset for a change to the cesium package's README) is fixed: a cesium patch changeset now says the README's Setup section covers the sky pack, and the changeset check passes. Its Minors are fixed: the worktree guard runs before the 220 MB fetch, and the summary repeats the retry command. The fetch is the existing one: pinned HTTPS sources checked by SHA-256 and size, parsed as data, no downloaded code runs. The reviewer couldn't verify that no data test reads the pack; the executor says CI's data job sets no SKY_DATA, so none does. A real end-to-end `npm run setup` wasn't run (the machine wasn't quiet); tests use a fake fetch and a temporary store. Train BBBB2 passed the type check, the scans and the full suite (a first run, BBBB, stopped on test/surfaceMap.test.ts timing out under load from an open game; it passed alone).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges once its train is green; setup builds the sky pack, and CI's data job skips it.
- B. B. Merge without the CI change: A round drops the ci.yml edit; CI's data job would then fetch and build the 220 MB pack on every run.
- C. C. Hold it: The sky pack stays a separate step (`npm run sky -- build`).

Recommended: A. Merge it. It is the one-command setup you asked for, with the sky rules intact, and the CI edit only keeps CI as it is today.

If unanswered by 2026-12-03T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.
