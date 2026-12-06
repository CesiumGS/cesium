---
id: CS-1939
title: "Merge CS-1747: owner-configured commands around Dyno measurements"
kind: decision
state: done
created: 2026-12-05
project: CS-389
decider: owner
answer: "A: merge (Recommended): Dyno reads hooks.json from its store; before, after and completion commands; nothing runs until the owner writes one"
answered_at: 2026-12-06T00:22:13Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1747? It lets a hooks.json in Dyno's local store folder (outside the repository) name three programs with their arguments: one run when a measurement ends (given its handle), one run before each local measurement that can refuse it (for example by taking a machine-wide lock), and one run afterwards to release it. They run as you, with no shell, detached, killed as a group on timeout; dyno capabilities shows only whether each is set. It edits the dyno skill.

Branch hitld/CS-1747-dyno-completion-reservation (131c4973ff), green in merge train A3 (full suite) on 2026-12-05 after an Opus review: its three Important findings (a timeout left a hook's children running; Ctrl-C on a direct run skipped the release; two old entry points skipped the reservation) were fixed, with tests that fail without the fixes. The file must be a regular file you own, not a symlink, not writable by others, in a folder others can't write; a file with any problem refuses every measurement. Risks: anything that runs as you, including an agent session, can write that file and make code run on every measurement (the repository's rule against config keys that run code covers checked-in files only); the commands inherit the requesting caller's environment; the reservation is a cooperative convention, not a security boundary.

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge: Dyno reads hooks.json from the store; nothing runs until you write one.
- B. B. Merge with the completion command only: A round drops the before and after commands; Dyno only notifies when a measurement ends.
- C. C. Hold: No hooks.

Recommended: A. Merge. It does what the item asks, fails closed, and runs nothing until you configure it; approve it knowing it adds a place outside the repository where a config file runs code.

If unanswered by 2026-12-09T12:00:00Z: C. Hold.

## Answer

The owner chose A through the question tool on 2026-12-05.
