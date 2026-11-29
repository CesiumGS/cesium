---
id: CS-517
title: "The agent system's pages: the merge queue, quotas, the controllers' steps and token ledgers"
kind: work
state: done
created: 2026-11-15
project: CS-389
needs: [CS-523]
claimed_by: orch-11-CS-517
---

The pages for the agent system's records, which the Work page's Flow view promises "when HITLd records them": the merge queue, quotas, the controllers' steps, and tokens spent per item and milestone from the ledger. Read through human-in-the-lead's read API, never by parsing its files.

## Done when

- Dyno shows the merge queue with each entry's state, the quotas with what is left of each, the controllers' latest steps, and tokens spent per item and per milestone, each with its source and the time it was read.
- Each page reads human-in-the-lead's read API at a version it checks, and says so when the API is missing or a different version.

Detail: `packages/next/bench/suite/DESIGN.md`, "Later, from HITLd's records".

## Notes

Done on 2026-11-25:

- One view on the Work page, Agents (`view=agents`), with four cards: Quotas, Merge queue, Controllers and Tokens. Its design note is `bench/suite/DESIGN.md`, "The Agents view".
- `scripts/workAgents.mjs` is its adapter. It runs three hitld commands with fixed arguments: `hitld version`, `hitld dashboard --json --no-write` (the metrics data contract; it writes no file and moves no digest cursor) and `hitld ledger tail`. It checks the ledger entries' version (2) and the metrics data contract's (1), and the page says so plainly when hitld is missing or answers in another version. Only display fields reach the page: never a host, session, harness reference, dispatch ID, note, logged text, project ID or account detail.
- Each card names its source command and when it was read; Quotas also says when hitld measured the use.
- Controllers: hitld 0.1.0-rc.1 records two controllers' steps, the dispatch gate (`paused`, `resumed`) and the watchdog (`stalled`, with its ladder step and reason). The others come with hitld's Controllers milestone (`hitld control evaluate` isn't built); the page says so and never runs it.
- Merge queue: hitld's fold of the ledger. A branch merged by hand isn't in hitld's ledger, so most of this repository's merges show on Your move, not here.
