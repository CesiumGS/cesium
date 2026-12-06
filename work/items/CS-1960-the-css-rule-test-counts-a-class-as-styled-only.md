---
id: CS-1960
title: The CSS-rule test counts a class as styled only when a rule styles it, not inside :not() or :has() or as a compound state class
kind: work
state: planned
created: 2026-12-05
project: CS-18
---

> **Source:** CS-705's review, relayed by orch-11 on 2026-12-05. `work-trail-clear` may be an unstyled hook.

## Done when

- The test's selector reading ignores classes inside `:not()` and `:has()`, and a compound state class doesn't count for its base class.
- `work-trail-clear` is either styled or named as a hook the test allows.
