---
id: CS-364
title: "The gallery shell: filters, editable source, checked-in thumbnails, the playground's later list"
kind: work
state: planned
created: 2026-11-13
project: CS-199
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/examples-and-the-gallery.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

Search and label filters, editing an example's source, thumbnails made by script, and the Slang playground's "Later" list.

Detail: `docs/design/examples-and-the-gallery.md`.

## Note (2026-12-04, committed)

Committed into CS-1772 (Dyno's gallery: the later roadmap) for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting, with the rest of the later roadmap. It stays there until the owner reads it and moves it, and it doesn't start before then.

Kept, not dropped: asked whether Sandcastle hosting (CS-635) replaces it, the owner answered "the gallery shell is still useful, since the gallery examples will do things that sandcastle can't do, like load open cascade, so i think we keep that one (or redefine it)". So the gallery shell stays for examples Sandcastle can't host, such as those that load Open CASCADE from the setup store, and its done-when is redefined against Sandcastle's scope when the owner orders it.
