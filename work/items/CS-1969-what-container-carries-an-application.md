---
id: CS-1969
title: What container carries an application curvilinear function, and how does it name its version?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: glTF + extension (Recommended): a minimal glTF asset whose forward graph carries a BENTLEY_curvilinear_function extension object (roles, outputs, parameters, inverse, accuracy, id, version); the version is the extension's name; the cache key is the runtime's hash"
answered_at: 2026-12-06T00:46:21Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 13.2, relayed by orch-11. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05. Basis: one-way door and public commitment (a format others will write, a published extension name).

## Question

A file format for application functions, and a published `BENTLEY_` extension name (the note's section 5).

## Options and recommendation

- **A (recommended):** a minimal glTF asset whose forward graph carries a `BENTLEY_curvilinear_function` extension object (inputs by role, outputs, parameters, inverse, accuracy, id, version); in memory, the same graph object. The format's version is the extension's name; the function's own `id` and `version` are for people; the cache key is the runtime's hash. One form on disk, validated by KHR's own schemas, openable by any glTF tool, ready for functions in content. Costs: a published extension name and shape; about ten lines of wrapper per file.
- **B:** the bare graph object in a JSON wrapper of our own. A format of our own that no glTF tool opens.
- **C:** A's file form without an extension: roles by variable names, outputs by a fixed `event/onStart` and `variable/set` pattern. The spec says variable names aren't used for execution, so meaning rests on a convention, and flow nodes enter the reader.

Bounded iteration (the note's 13.3) is a call, not a decision: fixed unrolling in the file, plain `KHR_interactivity`, bounded by the node cap.

## Answer

The owner chose A through the question tool on 2026-12-06. Bounded iteration stays the note's call: fixed unrolling, plain KHR_interactivity.
