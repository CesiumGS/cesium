---
id: CS-1785
title: test/routeTableCost.test.ts's lattice-sharing case passes under load
kind: work
state: done
created: 2026-12-04
project: CS-199
claimed_by: orch-11-CS-1785
---

> **Source:** orch-11 (2026-12-05), under the hermetic-tests rule in AGENTS.md. The case "a second shape of a kind costs the device nothing > lattices: two lattices of one degree share the route's modules and pipelines" failed under load twice and passed alone both times: in train LLLL at a load of 147 to 166 (7 of 7 alone after), and in CS-737's own full run at a load above 150.

## Done when

- The file is in the quarantine (`test/quarantine.ts` and AGENTS.md's list) until this item lands, with this item named.
- The case is hermetic: it counts the modules and pipelines it shares instead of depending on timing or on what else the worker has compiled, so it gives the same verdict under load and in any order.
- It passes the stress lane, and the file leaves the quarantine in the same change.
