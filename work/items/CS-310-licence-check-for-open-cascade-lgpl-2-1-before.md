---
id: CS-310
title: Licence check for Open Cascade (LGPL 2.1) before distribution
kind: external
state: done
created: 2026-11-13
project: CS-193
waiting_on: legal review
---

## Waiting on

OCCT is lazily loaded and example-only; its terms are to be checked before anything built with it is distributed. Source: `docs/design/breps-and-geometry-queries.md`, "Open".

## The owner's working assumption

The owner, 2026-11-30: "for cs-310, let's assume that we can't ship open cascade (but we can still pull it in from setup for the example gallery)".

Until a legal review says otherwise, nothing 2.0 publishes (a package, a build, a bundle, the handbook) contains Open CASCADE. `npm run setup` keeps fetching it into the setup store (`scripts/occtTools.mjs`), and the example gallery loads it from there, lazily, as it does today. Nothing waits on this item any more: CS-617 no longer needs it.

## Closed

The owner, 2026-11-30: "we can close CS-310 as decided (no shipping open cascade, ok in example via setup)". Decided, without a legal review: 2.0 doesn't ship Open CASCADE, and examples load it from the setup store. A legal review is needed only if that ever changes.
