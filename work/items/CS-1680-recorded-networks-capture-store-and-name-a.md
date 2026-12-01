---
id: CS-1680
title: "Recorded networks: capture, store and name a recording of the responses a scene needs, with no token in it"
kind: work
state: planned
created: 2026-11-30
project: CS-195
needs: [CS-1626]
---

## Done when

- **A design check** against the code at its base commit (the transport seam, the store's conventions, credential names) agrees with `docs/design/virtual-time-runs.md`'s Part 1, or names the difference.
- The capturing transport, the store folder (`RECORDINGS_DATA_DIR`, else `~/.cesium-bench/recordings`), its format in `scripts/dataFormats.mjs`, and `dyno data status` for it are built.
- `dyno lab <suite> --record` and `--extend` work.
- Planted canaries (a header token, an inherited query key, a token in an endpoint's body) are absent from the written recording, and a planted miss of the scan refuses the write.
- `recordingFrom` builds an in-memory recording for Node tests.

## Notes

From CS-1629's design (`docs/design/virtual-time-runs.md`, build item 2). Recordings live in the setup store outside the repository and never ship; no recording, and nothing made from one, goes in a commit, a build or the handbook.

Which datasets get recorded waits on the owner's decision "Which streamed content may a local recording hold?" (from CS-1629). The capture, store and scan don't.

Not decided here: Lab parity against 1.x in virtual time (CS-1629's second owner decision); the replay transport (CS-513).
