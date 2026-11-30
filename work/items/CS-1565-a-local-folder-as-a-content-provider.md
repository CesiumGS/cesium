---
id: CS-1565
title: "A local folder as a content provider: localFolder over a directory handle, a dropped directory or a directory input"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1564, CS-269, CS-1626]
---

> **Planned** from CS-1517's content profiles design and the owner's answers (CS-1544 to CS-1547), relayed by orch-11 on 2026-11-29.

## Done when

- `localFolder` provides content from a directory handle (the File System Access API), a dropped directory, or a directory input, with a random origin under `.invalid` and its own fetch provider, so a tileset's relative references resolve inside the folder.
- The conformance kit (`checkResolver`) runs against it.
- The browsers' support for the directory picker is checked and recorded, with dates, in `handbook/src/sources.ts`.
- **The parent rule** (from CS-1517's fix round): the folder provider serves its origin only to requests whose parent is on it, through `ProviderRequestInit.parent`, set by the tile, subtree and glTF loaders. A test plants a remote child that references the folder and sees it refused.

## Note (2026-11-29, the request path)

Needs the request path's implementation item, which CS-1617's design files; that need is added then.
