---
id: CS-1564
title: Worker requests go through the content's own fetch provider, and ResolvedAsset.fetch
kind: work
state: done
created: 2026-11-29
project: CS-191
needs: [CS-269]
claimed_by: orch-11-CS-1564
---

> **Planned** from CS-1517's content profiles design and the owner's answers (CS-1544 to CS-1547), relayed by orch-11 on 2026-11-29.

## Done when

- A resolved asset carries the fetch provider its content uses (`ResolvedAsset.fetch`, CS-1545 A), so a provider's files are reachable only from content its resolver opened.
- Worker requests go through that provider: the relay picks the provider by the job's scope, and the fetch seam's test accepts it as the one way.
- CS-269's round 2 refuses an unknown `fetch` field until this lands (CS-1517's call), so the engine never accepts a field it doesn't honor in workers.
