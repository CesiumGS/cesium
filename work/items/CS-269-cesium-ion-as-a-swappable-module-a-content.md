---
id: CS-269
title: "Cesium ion as a swappable module: a content-source interface and `@cesium/next/ion`"
kind: work
state: done
created: 2026-11-13
project: CS-191
needs: [CS-552, CS-847, CS-846, CS-1517]
claimed_by: orch-11-CS-269
touches: [packages/ion/**, packages/core/src/source/**, packages/core/src/io/fetchProvider.ts, packages/core/src/io/itwin.ts, packages/core/src/io/moonMap*.ts, packages/core/src/io/attribution.ts, packages/core/src/boundary/schema.ts, packages/core/src/index.ts, packages/core/src/internal.ts, packages/core/src/globe/ImageryProvider.ts, packages/core/src/scene/identity.ts, packages/core/src/streaming/**, packages/ui/src/**, packages/cesium/**, packages/core/src/thread/protocol.ts, test/registry/**, handbook/src/apiMap/**, handbook/src/tabs/ion.tsx, handbook/src/tabs/architecture.tsx, scripts/handbookContent.mjs, test/contentProfiles.test.ts, test/defineResolver.test.ts, test/resolverConformance.test.ts, test/viewerContent.test.ts, test/publishedConstructors.test.ts, test/ionModule.test.ts, test/trustBoundary.test.ts, test/handbookData.test.ts, test/importBoundary.test.ts, api/surface.txt, .changeset/**]
---

## Done when

- Core imports nothing ion-specific (the import-boundary test enforces it), and the ion implementation, Bing lookup and Moon loading live in `@cesium/next/ion`.
- ion is one option away, `Viewer.create(el, { content: ionProfile({ token }) })`; a Viewer with no content shows the offline profile and makes no content request.
- `checkResolver` passes for the URL resolver, ion's resolver and a test-only host resolver.
- The published declarations keep every non-public constructor (`test/publishedConstructors.test.ts`).
- An asset another service serves through ion loads with its URL unchanged.

Detail: `docs/design/ion-as-a-module.md`, "Decided to plan"; round 2 follows `docs/design/content-profiles.md`, "What CS-269's second round then does" (CS-1517, CS-1619 A).
