---
id: CS-1542
title: Does EngineErrorKind gain a "pick" kind?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:26:49.359Z
answered_via: question-tool
answered_by: owner
---

## Question

A pick that can't be encoded or read reports in `Engine.errors`. Does `EngineErrorKind` gain a "pick" kind?

Raised by CS-1503's picking design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Add "pick".
- B. Keep "frame", documented as covering picks.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Add \"pick\" (Recommended)".
