---
id: CS-1628
title: "CS-1602's follow-ups: duplicate fragments fail --strict, one test that can fail, and rule files per item where siblings would share a group"
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-1602]
---

> **Planned** from CS-1602's review (fragments for the shared lists), relayed by orch-11 on 2026-11-29.

## Done when

- `apiReference.mjs --strict` fails on `FRAGMENT_DUPLICATES`, which today it only reports, with a test.
- The apiReference test that can never fail (RULES is already sorted by `from` length) is replaced by one that fails when the order or the longest-match rule breaks.
- The migrated API reference rules are one file per group, not one per item, so two siblings adding rules to the same group still edit one file. Rule files split so a branch adds its own file, or `test/registry/README.md` says why a group file stays shared; a test merges two branches that add rules to the same group, with no conflict.
