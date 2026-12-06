---
id: CS-1748
title: Dyno's results name their controller and target machines, state their retention, are called results, and capabilities gives each suite's duration and cost
kind: work
state: done
created: 2026-12-04
project: CS-389
claimed_by: orch-11-CS-1748
---

## Done when

- `dyno result show --json` names the machine that controlled the measurement and the target machine measured, as opaque strings Dyno chooses (today they're the same machine, and the fields are ready for remote-driven measurements and the farm).
- Retention is stated: how long results are kept, what's pruned and when (pins excepted), and that a deleted result leaves a record saying so, never vanishing silently. `dyno result show` on a pruned result says it was pruned and when.
- The command line's words call a measurement's outcome a result (with a stable result ID), not a run. Old `run` commands keep working as aliases, and `api_version` follows Dyno's rule: renaming a field raises it, adding one doesn't.
- `dyno capabilities --json` gives each suite's estimated duration and cost (machine time, exclusivity, whether it needs quiet), from recorded runs where there are some, and says "unknown" where not.
- `--fake` covers each, and the `dyno` skill says how to read them.

## Notes

From a note by HITLd's team (2026-12-04), a proposed interface for a layer that plans work and asks Dyno for measurements through its command line. Dyno stays free of anything HITLd-specific: no imports of HITLd's code, no HITLd names in Dyno. The owner chose to file this gap. Points 1 (cost and duration per suite) and 4 (controller and target, retention, "result" naming) of the note.

Not decided here: the classification label (CS-737); comparisons (CS-773).

## Note (2026-12-04, HITLd issue 363)

HITLd's issue 363 (a project-owned data area in its private store, synced across the owner's machines) asks for retention the project controls, as a rule in data such as "keep everything a study cites". So Dyno's stated retention keeps every result a study cites, and every pinned one, and the rule is data in Dyno's store settings, not code. Results already carry a machine key; the controller and target fields here are what a per-device shard would be keyed by.
