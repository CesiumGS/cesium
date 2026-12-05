---
id: CS-1667
title: "Picking: the window pass's own view block"
kind: work
state: done
created: 2026-11-30
project: CS-191
needs: [CS-1608]
claimed_by: orch-11-CS-1667
---

## Done when

- The pick window pass gets its own view block instead of sharing the main view's, so a pick's camera and window come from the pick request alone (docs/design/pick-query-service.md).
- Tests cover a pick whose window differs from the main view's.

## Notes

From CS-1608 (picking step 3, encodePicks), relayed by orch-11 on 2026-11-30: it lands with or before step 4a (CS-1609, the pick window behind a switch), which now needs it.
