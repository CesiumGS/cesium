---
id: CS-1691
title: "Spike: a Euclidean signed distance from the coverage kernel, by closest point per quadratic piece in a band"
kind: work
state: proposed
created: 2026-11-30
project: CS-190
needs: [CS-1689]
---

**Proposal** (CS-686). Source: CS-1461's design (`docs/design/vector-seam.md`, section 13), filed by the chief of staff from its report. Why now: a decision tool for the seam: halos and outlines on the coverage kernel need the Euclidean distance (section 12, A2's distance). Rough size: small to medium, a measured spike. Decider: the owner. Filed: 2026-11-30.

## Done when

- Measured in the `vector-algorithms` suite (CS-1689) against the reference, with run IDs: accuracy against the algorithm's declared bound, and cost in Dyno.
- The report states the data, the settings, the costs, the comparison and the decision it asks for.
