---
id: CS-1553
title: May a content source open other content as its children (cross-kind references)?
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-29T16:47:27.326Z
answered_via: question-tool
answered_by: owner
---

## Question

May a content source open other content as its children, such as a USD stage that references a 3D Tiles tileset? It widens a trust boundary, since a locator read from a file reaches the host's resolvers.

Raised by CS-572's scene-model design (`docs/design/scene-model.md`, "Questions for the owner", on its branch), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Yes, through `SourceHost.reference`, for content that declares `references`, with locators resolved only through resolvers and origins the host's policy allows, no parent credentials passed to the child, the child contained by and ending with its parent, and `by-view` loading through the shared budget.
- B. No: a host reads what a source couldn't open and places it itself.
- C. A, for first-party kinds only until after the API review.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Yes, by host policy (Recommended)".
