---
id: CS-1896
title: "CS-304: how far toleranceHealer may widen a tolerance"
kind: decision
state: done
created: 2026-12-05
project: CS-193
decider: owner
answer: "A: keep these limits (Recommended): the factor and the extent's share bound the widening; callers can add maxGap"
answered_at: 2026-12-05T16:54:41Z
answered_via: question-tool
answered_by: owner
---

## Question

toleranceHealer widens a tolerance to cover a gap up to 1,000 times the file's own tolerance, never past 1% of the b-rep's extent, and never past maxGap meters when the caller gives one (maxGap has no default). Keep these limits, or also give maxGap a default absolute cap in meters?

CS-304 (branch hitld/CS-304-brep-from-usd, 934acc10b8), green in train NNNNN. Each widening is reported with its before and after; a non-finite gap or limit is skipped. usd-brep's mouse sample has a gap about 100 times its tolerance.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Keep these limits: The factor and the extent share bound the widening; callers can add maxGap.
- B. B. Add a default maxGap: Also cap the widening at a fixed distance (1 mm, say) unless the caller sets another.

Recommended: A. Keep these limits. A fixed cap in meters bites small parts and large ones differently, and the extent's share already scales with the part; B stays open.

If unanswered by 2026-12-08T12:00:00Z: A. Keep these limits.

## Answer

The owner chose A through the question tool on 2026-12-05.
