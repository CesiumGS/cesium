---
id: CS-1516
title: How does ion reach the Viewer without a privileged Viewer class?
kind: decision
state: done
created: 2026-11-28
project: CS-191
decider: owner
answer: E
answered_at: 2026-11-29T05:31:51.736Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-269's first round made the umbrella package's `Viewer` a subclass of `@cesium/ui`'s, so ion could be its default without a global. That turned ui's private constructor protected, and its `@internal` tag stripped it from the published declarations. The result is an implicit public `new Viewer()` that compiles and fails at run time. How should ion reach the Viewer, given that 2.0 serves many content providers, not just ion?

Raised by CS-269's second review and orch-11's structural note, on 2026-11-29. The owner asked: "tell me more about this umbrella thing...keep in mind that 2.0 is designed to work with multiple tile sources, not just ion (…). what does that imply here for both making ion easy to use and making other tile sources easy to use? (including loading them from local disk)".

## Options and recommendation

- A. A delegating facade: the umbrella's own Viewer with a private constructor and a static `create` that fills in ion's defaults.
- B. Keep the subclass, and publish the protected constructor.
- C. No umbrella Viewer: hosts pass ion's defaults themselves.
- D. Content profiles: one ui Viewer whose defaults are a profile (references plus resolvers), with `ionProfile()` among them, and an optional `createViewer` helper on the umbrella.
- E. Design it first: a short design note on profiles, resolvers and local-disk loading before CS-269's second round.

Recommended by the chief of staff: D.

## Answer

Recorded in the front matter. The owner chose "Design it first". CS-1517 is the design, and CS-269 waits for it.
