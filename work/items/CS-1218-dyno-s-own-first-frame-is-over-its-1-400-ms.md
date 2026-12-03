---
id: CS-1218
title: Dyno's own first frame is over its 1,400 ms cold-start budget
kind: work
state: done
created: 2026-11-24
project: CS-389
---

> **Proposal.** Source: CS-553's cold-start run 2026-11-24T10-59-19-411Z-mac-apple, relayed by orch-11 (2026-11-24). Why now: Dyno's own page took 1,567 ms to its first tick against its 1,400 ms budget, so the measurement read failed for a reason that isn't the page being measured. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- Dyno's own first tick is within its 1,400 ms cold-start budget, measured in Dyno, or the budget is restated with a reason.
- CS-553's cold-start run is taken again, and its read passes or fails on the page measured.

## Note (2026-12-03, closed by measurement)

The owner, 2026-12-02, on restating the budget: "Measure, then decide (Recommended): One quiet coldstart on today's main; if it's under 1.4 s, the budget stands and CS-1218 closes; if not, I bring you the number to restate it." The coldstart on main 694c0f50e3 (after CS-764, CS-765, CS-1711, CS-1712, CS-1720 and CS-1742), run 2026-12-03T04-21-10-133Z-mac-apple, had all 10 loads valid at the default quiet bars. Median first frame 1,160 ms (range 1,077 to 1,630 ms), within the 1,400 ms budget. Dyno's check: "within budget". The budget stands at 1,400 ms. The 500 ms goal is unchanged. The earlier run, 2026-12-03T03-16-58-763Z-mac-apple, had no valid loads until CS-1742.
