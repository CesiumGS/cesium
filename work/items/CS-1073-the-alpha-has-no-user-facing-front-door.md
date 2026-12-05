---
id: CS-1073
title: The alpha has no user-facing front door
kind: work
state: dropped
reason: "Folded into CS-932 on the owner's word (Fold into CS-932): its user-facing contents are in CS-932's widened README."
created: 2026-11-22
project: CS-609
---

> **Proposal.** Source: the Fable alpha1-path review (`fable-review-alpha1-path.md`, finding 5), 2026-11-22. Severity: Important. Land before: alpha.1. **Items:** CS-932, CS-896, CS-613, CS-619, CS-43. Decider: owner.

## Done when

- commit CS-932 for alpha.1 and widen it: user READMEs for the umbrella and core that state the supported browsers and renderers, the prerelease promise, known issues and where the examples are. File one item for the branch's root `README.md`, `CHANGES.md` pointer and `CONTRIBUTING.md`. File one item for a hand-written "what 2.0.0-alpha.1 is" changeset. Keep CS-896 proposed unless the owner wants hosted docs at alpha.1.
- The finding's evidence in the review is rechecked first, since the code may have moved.
