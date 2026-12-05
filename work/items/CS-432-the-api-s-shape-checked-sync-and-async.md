---
id: CS-432
title: "The API's shape checked: sync and async, cancelling, lifetimes, events, units and errors"
kind: work
state: done
created: 2026-11-14
project: CS-437
needs: [CS-101]
claimed_by: orch-11-CS-432
---

## Done when

The public surface is checked for shape, and each departure is listed with a proposed fix for the review (CS-102): synchronous against asynchronous, `AbortSignal` wherever work can be cancelled, `dispose` lifetimes, events or subscriptions against polling, units and reference frames named in types, and errors that say what to do. It also compares idioms with three.js, Babylon.js and MapLibre, as CS-102 asks. And no WebGPU type sits in a signature that a second renderer would have to honour (`docs/design/investigations-2026-11-13.md`, the rules for the API review; `docs/design/layers-engine-renderer-backend.md`).

Detail: `docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`, section 15.2.

## Result (2026-12-05)

The check is `docs/design/api-shape.md`: each departure with a proposed fix, five questions for the owner, eight build items and four amendments for the main session, and the comparison with three.js, Babylon.js and MapLibre GL JS. The handbook's Public API tab summarizes it ("The API's shape, checked").

Review round (2026-12-05), after a merge of the main line: the pick rule follows the owner's CS-1865 (on teardown every call rejects with an `AbortError`), `Engine.whenReady`'s signal is counted (36 calls take one, 52 don't), a child's own `remove()` is kept apart from a container's `remove(child)`, question 2 and build item 2 cite CS-1717 A and CS-136, each question states its cost in symbols, and build item 8 waits for question 4. Amendment 4 asks for the lifetime and picking design notes to follow CS-1865.
