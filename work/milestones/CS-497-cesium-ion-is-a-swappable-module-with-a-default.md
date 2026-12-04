---
id: CS-497
title: Cesium ion is a swappable module with a default token
kind: milestone
state: planned
created: 2026-11-15
project: CS-191
outcome: "ion sits behind a content-source interface in `cesium/ion`, a default evaluation token works with an on-screen notice, and requests and local content go through the same providers."
done_when:
  - "c1: ion is a swappable module behind the content-source interface, in cesium/ion, and the browser build's ion entry shares core's chunks."
  - "c2: A default evaluation token works with an on-screen notice, and the Viewer's warning says why a piece didn't load and what to do."
  - "c3: ion's credentials go through the request path's hook, and worker requests go through the content's own fetch provider."
  - "c4: Content loads from a local folder in the browser and from the file system in Node and Electron hosts, as content providers."
constraints: [CS-269 c1, CS-1696 c1, CS-270 c2, CS-271 c2, CS-1704 c2, CS-1592 c2, CS-1618 c3, CS-1564 c3, CS-1565 c4, CS-1566 c4]
check: "demo a gallery page with no token that draws ion's default content under the notice, then the same scene from a local folder through a content provider"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter. The outcome says `cesium/ion`, the umbrella's final name (CS-1697), for `@cesium/next/ion`.

## Notes

Proposed on 2026-11-15 for items no milestone held, and applied on the owner's answer. Its 3 items are constraints marked `c?` until shaping links each to a clause.

CS-1618, CS-1592 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

CS-1564 (worker requests through the content's own fetch provider) and CS-1565 (a local folder as a content provider) joined on 2026-11-29: both build on CS-269 and the request path.

CS-1566 joined on 2026-11-29: it needs CS-1565.
