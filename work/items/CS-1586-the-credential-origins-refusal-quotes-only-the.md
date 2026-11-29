---
id: CS-1586
title: The Credential origins refusal quotes only the normalized origin, never the raw entry
kind: work
state: planned
created: 2026-11-29
project: CS-191
---

> **Planned** from CS-1517's round 3 check, relayed by orch-11 on 2026-11-29.

`normalizeOrigin`'s refusal of a Credential's origins entry (`packages/core/src/io/fetchProvider.ts`, lines 271 to 273 when found) quotes the raw entry, userinfo included, and names the option wrongly. A refusal is printed, so it must not carry what the entry may hold.

## Done when

- The refusal quotes only the normalized parts (scheme, host and port), never the raw entry, and names the option the host passed.
- A test plants userinfo and a query in an origins entry and checks that neither appears in the error.
