---
id: CS-1591
title: Content built in memory loads with relative URIs, through an in-memory content provider with its own base
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1517]
---

> **Planned** from a host application's finding, relayed on 2026-11-29.

A `tileset.json` loaded from a `blob:` URL can't use relative content URIs, because they resolve against the blob URL. Hosts that build tilesets in memory need a base that relative URIs resolve against. Under CS-1517's profiles, each resolved asset carries its own fetch provider, so the general answer is a provider over content held in memory, with its own base, rather than a URL trick.

## Done when

- A host can register content built in memory (a map from paths to bytes or blobs) as a provider with its own base, and a tileset loaded through it resolves relative URIs within it.
- It follows CS-1517's resolver and provider seams and CS-1565's parent rule, and needs no change to how content URLs are addressed (CS-1585).
- A test loads a tileset with relative content URIs from memory.
