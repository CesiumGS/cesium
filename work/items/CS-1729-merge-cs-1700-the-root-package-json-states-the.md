---
id: CS-1729
title: Merge CS-1700, the root package.json states the toolchain
kind: decision
state: done
created: 2026-12-01
project: CS-609
decider: owner
answer: "A. A. Merge it: It merges once its train is green; a fresh clone with an old pnpm is told what to install."
answered_at: 2026-12-03T02:38:18Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1700 into main? As you chose on CS-1726 (A: pnpm stops, Node warns), the root package.json now says `engines.node` >=24.15 and `engines.pnpm` >=11.12.0. An older pnpm stops the install with pnpm's own error naming the version it needs; an older Node only warns; Node 25 installs as today. pnpm's engineStrict is not set, so no dependency's engines can block an install. AGENTS.md, the README and docs/hosts/packed-builds.md say the same: Node 24.15 or later, Node 25 works, pnpm 11.12.0 or later (corepack enable pnpm, or npm install --global pnpm@11.12.0). The lockfile doesn't change, and no published package's engines change (they stay >=24: a host application needs only Node 24 at run time; the 24.15 floor comes from dev tooling).

A Sonnet review's Important (engineStrict would have blocked Node 25 and Node 24.0 to 24.14 through dependencies' engines) is resolved by your answer: engineStrict is gone. Its Minors are fixed: the test's pnpm spawn works on Windows, and the pnpm check has its own test. No preinstall script, so no key that runs code. A new test plants an old pnpm (the install stops) and an old Node (it warns) through the real pnpm in a scratch folder. Train CCCC2 passed the type check, the scans and the full suite (CCCC first stopped on the affected-tests lists not naming what the new test reads; fixed with a registry fragment).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges once its train is green; a fresh clone with an old pnpm is told what to install.
- B. B. Hold it: package.json keeps engines.node >=22.17.0 and no pnpm floor.

Recommended: A. Merge it. It is the check you chose, and nothing that works today breaks.

If unanswered by 2026-12-03T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
