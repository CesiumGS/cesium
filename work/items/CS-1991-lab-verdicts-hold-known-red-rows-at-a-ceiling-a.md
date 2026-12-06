---
id: CS-1991
title: "Lab verdicts hold known-red rows at a ceiling: a checked-in list of suite and row, with the metric and today's value, so a row can't get worse and the rest of its suite is protected now"
kind: work
state: planned
created: 2026-12-05
project: CS-199
needs: [CS-983]
---

> **Planned** under the owner's answer to CS-1950 on 2026-12-05, "A: merge, pin red rows (Recommended)": CS-983's Lab verdicts merge, each red row is held at today's value, and each gets its own item to close the gap. Source: orch-11's list after CS-983's replay; the values were measured on that day's Apple results and stay in Dyno's results store.

CS-983 gives Lab suites verdicts. Four suites are red on main for reasons of their own (CS-1992, CS-1993, CS-1952 and CS-1994), and a red suite protects none of its other rows from regressions.

## Done when

- A checked-in list names each known-red row: suite, row, metric and today's value as its ceiling, and the item that owns it.
- The verdict reads the list and passes a listed row while it is at or under its ceiling, and fails it above. The rest of the suite is judged as usual.
- When a row's item closes, the row leaves the list or its ceiling is reset, in that item's change. A test fails on a row whose item is done.
- The dyno skill says how to read a held row.

## Not decided here

- Why each row is red, and its fix: the row's own item.
