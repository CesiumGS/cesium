---
id: CS-1744
title: An engineering frame with geoidFallback never takes a ballpark operation, even with allowBallpark
kind: work
state: done
created: 2026-12-04
project: CS-189
claimed_by: orch-11-CS-1744
---

## Done when

- In `packages/crs/src/engineering/` (`EngineeringFrame.ts`, `crs.ts`): when a frame declares `geoidFallback`, a ballpark operation is never taken, even with `allowBallpark`. The geoid fallback, with its stated uncertainty, is used instead. Without `geoidFallback`, `allowBallpark` behaves as today.
- The TSDoc on both options says so, and `docs/design/bodies-frames-and-engineering-coordinates.md` drops the question from "Held for the owner, still open".
- Tests cover a compound CRS with an MLLW-style vertical part with both options set (the fallback wins, with its accuracy), and with `allowBallpark` alone (the ballpark, with undefined accuracy). `npm run test:data` runs, since it's under `packages/crs`.

## Notes

The owner answered CS-257 on 2026-12-04: "Prefer the geoid fallback".
