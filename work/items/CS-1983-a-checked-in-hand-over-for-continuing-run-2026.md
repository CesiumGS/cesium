---
id: CS-1983
title: A checked-in hand-over for continuing run 2026-11-19-1 on the owner's Windows laptop
kind: work
state: done
created: 2026-12-05
project: CS-18
claimed_by: orch-11-CS-1983
---

> **Source:** the owner, 2026-12-05: "let's start working towards a good stopping point, i want to move over to my windows machine, so we'll need to let in progress work finish, not start any more work, make sure everything needed by a fresh clone and fresh session is in the repo to start working there, and to create a bundle". Then, through the question tool: "Enroll and run there".

## Done when

- A checked-in note (under `docs/`, named for this item) says how a fresh session on the Windows laptop resumes run 2026-11-19-1:
  - the store enrollment steps (`device init --cloud`, the Mac's approval by fingerprint, `store pull`);
  - `HITLD_ID_BLOCK=second-machine`;
  - the tools to install (Node, pnpm, the Rust toolchain, slangc through `SLANGC`) and the setup store (`npm run setup`).
- It lists each parked branch with its state and next step, and the order of the queue.
- It says which of the orchestrator's helper scripts a successor needs, and how they run on Windows.
- Nothing private goes in it: no tokens, store keys, absolute paths or confidential context.
