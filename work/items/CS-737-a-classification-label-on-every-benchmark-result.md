---
id: CS-737
title: A classification label on every benchmark result
kind: work
state: done
created: 2026-11-19
project: CS-389
needs: [CS-734, CS-728, CS-721]
claimed_by: orch-11-CS-737
touches: [bench/suite/storage/**, bench/suite/commands/result.mjs, bench/suite/cli.mjs, bench/suite/schema.ts, test/bench*.test.ts]
---

From CS-717's design, filed by the main session on 2026-11-19 for milestone CS-722 (the owner: take the design's output and make an alpha milestone). The design is `docs/design/benchmark-devices-and-sharing.md` (CS-717), section 8. Rough size: small.

Model: the most capable one for design-heavy parts, a fast one for the rest.

## Done when

- Every new run records `classification`, from the store's default or `--classification`, and legacy runs read with the default (tested).
- `dyno result show` prints no raw values without `--values`, and `dyno result fetch` refuses to put a confidential blob into a git working tree (tested).
- A relabel is an event, and the run file doesn't change.

## Note (2026-12-04, HITLd's measurement interface and issue 363)

HITLd's interface note proposes a two-dimensional label: who or what may read the data (the public, any agent including a remote model, a local model only, no model, the owner only), and where it may go (anywhere, the synced private store, this machine only). Its issue 363 would sync project data across the owner's machines through HITLd's private store. So the label set stays open (CS-728 A's confidential, internal and public included), and the label can carry where a result may go. The default keeps results on the machine that made them until the owner chooses otherwise, so no sync moves a result its label doesn't allow. Dyno stores the label and never writes values anywhere public; it doesn't enforce HITLd's rules beyond that.
