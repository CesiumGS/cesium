---
id: CS-1602
title: scripts' apiGroups table and the affected-tests lists take fragments, as CS-1496 made for the registries, so sibling branches don't edit one shared table
kind: work
state: done
created: 2026-11-29
project: CS-199
claimed_by: orch-11-CS-1602
---

> **Proposed** from CS-848's and CS-1480's reports, relayed by orch-11 on 2026-11-29.

CS-848 had to add a rule to `scripts`' apiGroups table, the one `test/apiReference.test.ts` checks every exported symbol against, so its replay failed beside a sibling merge. That is the shared-table break CS-1496 removed for the registries by giving them fragments.

The affected-tests lists (`SCANS`, `INPUTS`, `OWN_FILES`) were considered too and left out: CS-1480's report found its train failure came from three branches that never saw its lists, which stops once CS-1480 merges; fragments there would only spare textual conflicts. Revisit if those lists start conflicting between siblings.

## Done when

- Each area's apiGroups rules live in a fragment of its own, assembled where the table is read, the way CS-1496's registry fragments are.
- The affected-tests lists in `test/affected.ts` (SCANS, INPUTS, OWN_FILES) take fragments too, so a branch that adds a disk-reading test adds its own entry in its own file.
- A test merges two branches that each add a rule, and two that each add a list entry, with no conflict.
- `test/apiReference.test.ts` reads the assembled table and its failures name the fragment to edit.

## Note (2026-11-29, widened and planned)

The owner chose it among the iteration-speed work that goes first on the unpause ("Fragments for shared lists"). Since CS-1480 merged, its lists broke three sibling merges in a row (each new disk-reading test needed an entry on CS-1480's branch), so the lists half is in scope now.
