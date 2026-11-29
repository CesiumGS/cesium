---
id: CS-1531
title: Merge CS-1479, unit and integration test projects, with unit tests run without per-file isolation
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: "A. A. Merge it: It joins the next merge train, which runs the full suite because the test setup changes, and merges with merge-item.sh once it passes; CS-1480 follows on top."
answered_at: 2026-11-29T16:11:51.252Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1479 into main? Vitest runs as projects: unit (isolate off, with a setup that puts globals, timers, mocks, environment variables and stubs back after each file), unit-isolated (files that mock or reset modules, plus a reasoned list), and integration (chosen by a rule: a test whose imports reach child processes, worker threads, TypeScript, esbuild or Vite, a short heavy list, and test/data). The quarantine is a fourth project only when TEST_QUARANTINE asks. npm test runs them all; test:unit and test:integration run one. frameCatalog's 185 s was cut to what it checks, with every tracked accuracy and the daily 2000 to 2050 loop kept.

Started and run under your testing exception. It changes vite.config.ts's test block, package.json (test:unit and test:integration) and AGENTS.md's Testing cadence (one bullet after CS-1504's train bullet), owner paths the item names. Its Opus review found no Important: no test file falls out of every project or runs twice (395 unit, 20 unit-isolated, 63 integration when reviewed), and frameCatalog keeps every check. One round fixed all seven Minors with tests: the project lists are computed for any Vitest start, including an IDE's; test files are walked recursively, with a test that each is in exactly one project; globals that can't be put back fail by name; esbuild, a bare worker_threads and .tsx/.cjs helpers count as integration; two files that assert global counts and every vi.resetModules caller run isolated; the quarantine refuses a test/data entry. Its full suite under load had 8 timeouts, all integration files and none in unit; the six files passed on rerun. Left for others: the measurement of unit and full-suite wall time (Dyno has no instrument yet, CS-1494) and the affected-tests gate's use of the projects (CS-1480). Checked by the orchestrator on the replay (a squash onto main after CS-1478's merge; equal to the branch's tree but for main's later CS-1509 text fix). It changes the test setup, so its train runs the full suite. A third round (2026-11-29) followed its first gate on main: any unit test whose imports read process memory runs isolated, with a test, and trustBoundary's I2 check (which failed about one run in three even alone, because V8 frees dead array buffers late; on the base too) takes readings until two agree and keeps the lower; its scoped check found no Important. Its cheap gates skip the related rerun because it changes the test setup: its train runs the full suite, which is where its tests run on main's tip.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train, which runs the full suite because the test setup changes, and merges with merge-item.sh once it passes; CS-1480 follows on top.
- B. B. Hold it: Nothing merges; the suite keeps one worker per file, and CS-1480 waits.

Recommended: A. Merge it. Its review found no Important, its Minors are fixed and tested, and CS-1480's gate builds on it.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
