---
id: CS-1716
title: Add a small public entry that starts the GPU adapter and device request before the engine's modules load?
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "Not now: Keep CS-1712's neutral change as the one place a later fix adopts a request from; no new public name."
answered_at: 2026-12-01T19:06:14Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1712 measured neutral: coldstart run 2026-12-01T18-43-23-378Z-mac-apple, base and tip interleaved, 20 of 20 valid, gave a ratio of 1.00 on the first frame, the device phase and the engine phase. The engine's modules are all static imports, loaded before `Engine.create` runs, so the GPU adapter and device request (about 200 ms) can't start sooner from inside it. Overlapping those 200 ms needs a page to ask before the engine's modules load, through a new small public entry (for example `@cesium/core/early`) whose request `Engine.create` adopts when its options match. That's a new, permanent public name, with no change to trust.

## Options and recommendation

- A. Yes, add it: Dyno's page is its first user, and it's measured in a production build before promising a number. Its merge comes to the owner for the API.
- B. Not now: CS-1712's neutral change stays as the one place a later fix adopts a request from, and there's no new public name.

Recommended (CS-1712's executor and the chief of staff): A.

## Answer

B, in the front matter. No contingent item is filed.
