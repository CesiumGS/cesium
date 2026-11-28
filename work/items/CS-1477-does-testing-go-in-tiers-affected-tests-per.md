---
id: CS-1477
title: "Does testing go in tiers: affected tests per commit and gate, the full suite once per merge batch and nightly?"
kind: decision
state: done
created: 2026-11-27
project: CS-199
decider: owner
answer: A
answered_at: 2026-11-28T05:50:51.677Z
answered_via: question-tool
answered_by: owner
---

## Question

Does testing go in tiers, so the full suite stops running on every commit?

- focused tests while iterating;
- the tests the changed files affect, before each commit and as a branch's cheap gate;
- the full suite, with the heavy integration and data tests, once per merge batch and nightly;
- Lab and Dyno only when rendering is touched.

Raised by the chief of staff on 2026-11-28, from the owner's question: "how can we be significantly smarter about how we're testing to provide good test coverage while maintaining high velocity?"

The evidence, from the orchestrator's logs:

- In 27 recorded full runs, every one had at least one failure, from 1 to 60. Nearly all passed when run alone, and 181 such reruns are logged.
- The full suite takes 4.5 to 8 minutes (8,331 tests in 473 files). It runs in every executor round (`AGENTS.md`: "Before committing, run the full `npm test` once"), then in a branch's cheap gates, then in the merge batch.
- The machine has 8 cores (4 performance, 4 efficiency) shared by 8 executors and 3 heavy-lock slots, and its load reached 100 to 160 today. The extra full runs make the load that makes timing tests fail.

## Options and recommendation

- A. Tiers as above. The batch's full suite is the gate, and a red batch is bisected. Mutation proofs are asked for where they pay: engine logic, yes; wording, docs and coverage-table rows, no.
- B. Keep the full suite before every commit.

Recommended by the chief of staff: A, after CS-1478 makes the suite deterministic, so a red batch means a real failure.

## Answer

Recorded in the front matter. The owner, on 2026-11-28: "Yes, file it", to "Adopt the tiered test plan and file its items?", then "include the mutation proof fix in that too".
