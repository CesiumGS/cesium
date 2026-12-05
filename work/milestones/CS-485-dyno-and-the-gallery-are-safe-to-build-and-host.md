---
id: CS-485
title: Dyno and the gallery are safe to build and host
kind: milestone
state: planned
created: 2026-11-15
project: CS-199
outcome: "The dev server and bench suite have no open Snyk findings, share keys and ion tokens stay out of builds, the built gallery runs from static hosting, and Dyno's measurements and fallbacks hold on any machine and serve an outside controller."
done_when:
  - "c1: No open Snyk findings in the dev server or the bench suite."
  - "c2: Share keys and ion tokens never reach a build, a URL or a log: the headless runner seeds the token at run time, and an empty token setting means no token, with no fallback to a remembered one."
  - "c3: The built gallery runs from static hosting: its data paths, error alert and favicon work with no dev server."
  - "c4: Default content and gallery examples fall back to the evaluation token where an account's token can't reach them, and say what didn't load and why, one warning per failed tileset."
  - "c5: Dyno works on a fresh clone and on Windows, and its quiet rule and measurement states hold on a loaded Mac: preemptible system work isn't counted, and a run says waiting-for-lock until it measures."
  - "c6: An outside controller drives Dyno's measurements: configured commands run on completion and around each local run, and results name their machines, state their retention and keep what a study cites."
constraints: [CS-358 c1, CS-359 c2, CS-413 c2, CS-1127 c2, CS-1624 c2, CS-360 c3, CS-1701 c4, CS-1703 c4, CS-1740 c4, CS-1705 c5, CS-1721 c5, CS-1724 c5, CS-1732 c5, CS-1742 c5, CS-1747 c6, CS-1748 c6, CS-1750 c4, CS-1757 c5, CS-1599 c2, CS-1571 c5, CS-1447 c2, CS-1397 c5, CS-1371 c5, CS-912 c5, CS-1036 c5]
check: "demo the built gallery served from a static host with no token in its files, a Snyk scan of the dev server and bench suite with no open findings, and a Dyno measurement driven by a configured completion command"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter. The outcome now also names Dyno's measurements and fallbacks, which its items already covered (CS-1701 to CS-1748).

## Notes

Proposed on 2026-11-15 for items no milestone held, and applied on the owner's answer. Its 4 items are constraints marked `c?` until shaping links each to a clause.

On 2026-11-24, CS-1127 joined: it was planned in no milestone, and alpha.1 already needs it through CS-359.

CS-1624 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

## Note (2026-12-04, Health)

Joined on 2026-12-04, from the Health view's "planned work in no milestone", by the owner's 2026-11-29 rule that every planned item goes into the milestone it serves.
