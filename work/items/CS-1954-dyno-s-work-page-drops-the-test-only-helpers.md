---
id: CS-1954
title: Dyno's Work page drops the test-only helpers nothing uses
kind: work
state: planned
created: 2026-12-05
project: CS-18
---

> **Source:** CS-703's executor, relayed by orch-11 on 2026-12-05.

## Done when

- Each test-only export of the Work page's modules is checked for users before it goes; the ones nothing uses are removed with their tests.
- `noMilestoneOf` stays, with its line in DESIGN.md, since the Health view (CS-745) plans to use it.
