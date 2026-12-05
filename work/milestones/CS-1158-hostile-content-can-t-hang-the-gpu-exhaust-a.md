---
id: CS-1158
title: Hostile content can't hang the GPU, exhaust a worker or reach past its tile
kind: milestone
state: planned
created: 2026-11-23
project: CS-191
outcome: A tileset, model or file from an untrusted source can't run a shader loop without bound, make a worker allocate or recurse past stated limits, name a feature in another tile, or send credentials to another origin; each limit has a test.
done_when:
  - "c1: No shader loop runs without a constant bound, and a render feature reaches the GPU only through the seams, each enforced by a test."
  - "c2: A content worker can't be made to allocate, recurse or build a graph past stated limits, a hung worker ends, every inlet passes one trust boundary, AVIF headers are read for the size check, and worker messages are validated."
  - "c3: A tile can't name a feature in another item: feature IDs and counts from content are checked."
  - "c4: Credentials go only to their own origins, and a base URL's query is never copied to another origin."
constraints: [CS-971 c1, CS-972 c1, CS-969 c2, CS-1188 c2, CS-1295 c2, CS-1577 c2, CS-970 c3, CS-966 c4, CS-771 c1, CS-1568 c2, CS-1884 c2, CS-1029 c1, CS-1082 c1, CS-1221 c2, CS-1225 c2, CS-1289 c1, CS-1317 c1, CS-1068 c2, CS-1098 c4, CS-1222 c2, CS-1226 c2, CS-1304 c2, CS-1069 c2, CS-1223 c2, CS-1227 c2, CS-1189 c2, CS-1220 c2, CS-1224 c3, CS-1191 c2]
check: "integration-test the hostile-content tests: each stated limit has a test that feeds a file past it and sees the refusal"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

Grouped from alpha.1's loose work items (CS-1157): the hostile-content checks from the Fable reviews of 2026-11-22.

On 2026-11-24, CS-1188 and CS-1295 joined. They were planned outside every release, and the owner asked that no planned work sit outside the release chain.

CS-1577 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.
