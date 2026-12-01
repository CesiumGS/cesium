---
id: CS-1694
title: "The six 1.x parity suites in virtual time: 1.x's settled answers cached per recording, version, camera and size, and only 2.0 replayed"
kind: work
state: planned
created: 2026-11-30
project: CS-195
needs: [CS-513]
---

## Done when

- The globe, imagery, heights, selection, tileset and models suites cache 1.x's settled answers, keyed by the recording's ID, the pinned 1.x version, the camera and the canvas size, in the store outside the repository.
- A run replays only 2.0 in virtual time against the cached answer. A cache miss runs 1.x once in real time on the recording, through the Lab's router, and stores its answer.
- The 1.x oracle is not patched: no stepped clock and no replay transport inside it.
- A cached answer is never reused across a 1.x version, a recording, a camera or a size it wasn't made for, and a test plants each mismatch.
- The six suites match their real-time results on the same recording, and Dyno's results record that 2.0 ran in virtual time against a cached 1.x answer.

## Notes

The owner answered CS-1685 A on 2026-11-30. From CS-1629's design (`docs/design/virtual-time-runs.md`). Recordings hold licensed copies only (CS-1684 A).
