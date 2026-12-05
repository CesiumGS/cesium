---
id: CS-1869
title: The host-shaped fixture builds with webpack too, pinned as a dev dependency
kind: work
state: planned
created: 2026-12-05
project: CS-199
needs: [CS-1868, CS-1471]
---

> **Source:** CS-1471's report (2026-12-05), relayed by orch-11.

## Done when

- The host-shaped fixture also builds its host with webpack, pinned as a dev dependency (CS-1868), offline from the packed tarballs, and the host's checks pass.
- webpack's security review (maintenance, advisories, install scripts) is recorded here before it's added; the manifest change is the owner's merge.
