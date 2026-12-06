---
id: CS-1971
title: Are application curvilinear functions content, accepted from any source and drawn by 2.0's route compiler?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: content, under limits"
answered_at: 2026-12-06T00:54:50Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 13.5, relayed by orch-11. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05. Basis: security (a trust boundary) and rule change (option A reopens two of the owner's answers).

## Question

Is an application function untrusted declarative content, read by the runtime's front end in its worker and drawn by 2.0's route compiler from any source, including fetched files and, later, content? Today only an application's own JavaScript reaches 2.0's WGSL writer. Taking functions from content means 2.0 makes a shader from content, which reopens "No shader is ever made from a style" (the owner's "Runtime drives GPU") and the security reason behind CS-1778 ("bringing content sourced shaders into automatically is too much of a security risk to the engines"). The parallel is CS-1906; `docs/design/wgsl-input.md` section 4.6 covers shader trust for fetched content (the note's section 11).

## Options and recommendation

- **A (recommended, staged as B until a content inlet exists):** functions are content: untrusted, bounded by construction, fuzzed, read in the worker; 2.0's route compiler writes WGSL from them as it does from JavaScript today, with every loop bounded by a constant and every index clamped. 2.0's TypeScript reader then parses content on the engine's thread, so it needs its own limits, hostile tests and fuzzing. The first release takes functions only through the host's API; the step to content is asked again, with CS-1906's answer and section 4.6's trust design in hand, before any content inlet carries a function.
- **B:** the host's only: the runtime and 2.0 accept a function only through the host's API call, never from content. A model or tileset can't carry its own warp until this is asked again.
- **C:** content, but never to a shader writer: functions from content run only on the CPU and through the runtime's interpreter, and 2.0 draws such content through a fitted map. Approximate, a fit per draw, and two drawing paths.

## Answer

The owner, 2026-12-05, through the question tool, chose "A: content, under limits (Recommended)", after asking: "isn't KHR_interactivity designed to be safe from untrusted sources? seems like if we use that format for bringing in curvilinear functions then that's ok for the runtime to turn into GPU code". Functions from any source, content included, compile to WGSL in 2.0's route compiler. This narrows CS-1778: no shader code comes from content, but our own writer may make a shader from a bounded, loop-free KHR_interactivity graph. Conditions: a node cap and a per-vertex cost budget, with a fitted map or a refusal over budget; size limits, hostile-input tests and fuzzing for 2.0's TypeScript reader; a hostile Lab suite. Content carries functions once a content inlet exists. CS-1906 (a runtime kernel from a style) is not decided by this answer.
