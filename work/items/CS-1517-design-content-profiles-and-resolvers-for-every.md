---
id: CS-1517
title: "Design: content profiles and resolvers for every provider (ion, a host application's own content service, local disk), so the Viewer has one class and ion is one line away"
kind: work
state: done
created: 2026-11-28
project: CS-191
needs: [CS-1516]
claimed_by: orch-11-CS-1517
touches: [docs/design, handbook/src/tabs]
---

> **Committed by the owner (2026-11-29)** through CS-1516 ("Design it first"), after: "keep in mind that 2.0 is designed to work with multiple tile sources, not just ion (…). what does that imply here for both making ion easy to use and making other tile sources easy to use? (including loading them from local disk)". Source: orch-11's structural note on CS-269, and `docs/design/content-source-seam.md` ("How ion and other hosts supply content").

## Done when

- **A design note** in `docs/design/`, extending the content-source seam's note, covering:
  - **content profiles:** a profile is a list of asset references plus the resolvers they need. It is the Viewer's default content: `ionProfile({ token })`, an offline profile, and a host application's own profile;
  - **one Viewer:** `@cesium/ui`'s single `Viewer`, with no subclass or facade, and what the umbrella package adds, if anything (for example a `createViewer` helper that uses `ionProfile()` when none is given);
  - **registering providers:** a small `defineResolver({ id, accepts, resolve })` helper, and a conformance kit a provider runs against its resolver, covering credentials renewing on a 401, credits, aborts and relative references;
  - **local disk:** a folder served by a dev server (plain URLs); a folder the user picks (the File System Access API, or drag and drop) as a fetch provider over that directory, so a tileset's relative references resolve inside it; and a file-system fetch provider for Node or Electron hosts. Every relative URL inside a tileset resolves through the same fetch provider;
  - **a published-types test** that fails on any public class whose published declarations allow `new X()` when its source constructor isn't public;
  - what CS-269's second round then does. CS-1377 (lockstep) and CS-1378 (only `./ion` on the umbrella) stand.
- **Decisions for the owner** come back as decision items.
- **The handbook tab** that describes content sources is updated in the same change.
