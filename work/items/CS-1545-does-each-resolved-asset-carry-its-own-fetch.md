---
id: CS-1545
title: Does each resolved asset carry its own fetch provider?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:27:06.182Z
answered_via: question-tool
answered_by: owner
---

## Question

Does each resolved asset carry the fetch provider its content uses (`ResolvedAsset.fetch`), so a picked folder's files are reachable only from content its resolver opened? This is a security boundary and a public commitment.

Raised by CS-1517's content profiles design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Per asset: each resolved asset carries its own fetch provider.
- B. One page-wide fetch provider.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Per asset (Recommended)".
