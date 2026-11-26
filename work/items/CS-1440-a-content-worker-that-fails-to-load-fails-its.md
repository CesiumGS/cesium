---
id: CS-1440
title: A content worker that fails to load fails its requests and reports in Engine.errors
kind: work
state: planned
created: 2026-11-25
project: CS-191
---

> **Planned at the owner's word (2026-11-25, "plan both"): tiles fail silently for a host, which can't diagnose it.** Proposal text follows. Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: a host can't tell that tiles will never load. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- When a content worker's script fails to load (a 403 or a 404), the requests waiting on it fail, and an error naming the worker's URL appears in `Engine.errors`. Today they stay in flight forever (loading 1, in flight 1). Tested with a worker URL that returns 404.
