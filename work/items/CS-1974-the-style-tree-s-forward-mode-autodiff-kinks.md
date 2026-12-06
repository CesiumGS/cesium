---
id: CS-1974
title: The style tree's forward-mode autodiff, kinks and steps, interval evaluation and first-order Taylor models, ported from 2.0's ir/
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1926]
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 14.1, item 1. Under CS-1926 A (built-ins, then application functions).

## Done when

- The style tree evaluates forward-mode autodiff (Jacobians and Hessians as programs), kinks and steps, interval evaluation and first-order Taylor models, ported from 2.0's `ir/ad.ts`, `kinks.ts`, `interval.ts` and `taylor.ts`.
- Each is checked against 2.0's version on a vector record.
