---
id: CS-1159
title: Time and reference frames say what they are
kind: milestone
state: planned
created: 2026-11-22
project: CS-196
outcome: The ITRF frame in use names its realization, confirmed from the EOP series, and Instant states its resolution behind methods, so an accuracy figure can name what it rests on.
done_when:
  - "c1: The frame now called ITRF is named by the realization its Earth orientation data give, confirmed against the EOP series the setup store holds and cited with that series' version. Every frame in the catalog names its realization, in its name or its accuracy note. A request for another ITRF realization is refused by name. The 0.26 m difference against SPICE is explained in the accuracy note, or reduced."
  - "c2: Instant's storage is private: callers take time differences, convert between time scales and format through methods, never a raw field. Its doc states its resolution near the present as an accuracy term."
  - "c3: Each measurement's accuracy statement names the ITRF realization its Earth-fixed positions are in, and carries Instant's time resolution as a term sized by the relative velocity."
constraints: [CS-1020 c1, CS-1021 c2, CS-1753 c3]
check: "integration-test npm run test:data with test/frameCatalog.test.ts and test/instant.test.ts: the realization is checked against the stored EOP series, another realization is refused, and no caller outside packages/time reads Instant's storage"
---

## Done when

Drafted on 2026-12-04 from CS-1020's and CS-1021's done-whens, for the owner's review. The clauses, the check and each constraint's clause are in the front matter.

CS-1518 (the placement-graph design) left on 2026-12-04 for its own milestone, CS-1752 (a host's placement graph maps onto 2.0), on the owner's word: it serves a different outcome.

## Check

`npm run test:data` checks the ITRF frame's realization against the EOP series in the setup store, with its version. `test/frameCatalog.test.ts` checks that every catalog frame names its realization and that a request for another ITRF realization is refused by name. `test/instant.test.ts` and the type check show Instant's storage is private: no code outside `packages/time` reads it.

## Shaping answers

- The outcome's last part, "so an accuracy figure can name what it rests on": asked whether each measurement's accuracy statement should carry the realization and the time resolution, beyond the frame's and Instant's documentation, the owner chose "Put them in each result" (2026-12-04). That is c3, built by CS-1753.

## Notes

Grouped from alpha.1's loose work items (CS-1157).

CS-1518 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.
