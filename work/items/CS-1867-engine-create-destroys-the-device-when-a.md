---
id: CS-1867
title: Engine.create destroys the device when a startup compile fails
kind: work
state: planned
created: 2026-12-05
project: CS-191
---

> **Source:** CS-1469's review (2026-12-05), relayed by orch-11. A pre-existing problem: when a pipeline compile fails during `Engine.create`, the device it created isn't destroyed.

## Done when

- `Engine.create` destroys the device it created when a startup compile fails, then rejects naming the failure.
- A fake-device test covers it, with a mutation shown failing.
