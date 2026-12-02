---
id: CS-1717
title: Does the engine expose a public signal when every pipeline is made, beside Engine.create?
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "Add a public signal: Expose an 'every pipeline made' promise beside Engine.create (a public API addition)."
answered_at: 2026-12-02T02:09:13Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-1711 (the first frame's pipelines first): `Engine.create` now resolves after 78 of 118 compiles, and the other 40 compile after it. Internally a promise exists for the later round (`ctx.pipelines.laterSettled()`). Should a host application get a public signal for it?

## Options and recommendation

- A. Yes, add a public signal: an 'every pipeline made' promise beside `Engine.create` (a public API addition).
- B. No: `whenReady` covers it once CS-1711's translucent-pass fix is in.

Recommended (CS-1711's executor and its reviewer): B.

## Answer

A, in the front matter. CS-1719 builds it, after CS-1711.
