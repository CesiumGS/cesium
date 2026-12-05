---
id: CS-1892
title: "CS-597: may a sampled bound be published as a stated accuracy"
kind: decision
state: done
created: 2026-12-05
project: CS-596
decider: owner
answer: "A: yes, labeled sampled (Recommended): a sampled bound may be published as a stated accuracy, with its sample and measured maximum, labeled sampled, and moved to proved as proofs land"
answered_at: 2026-12-05T16:48:51Z
answered_via: question-tool
answered_by: owner
---

## Question

Many of CS-597's error bounds are sampled: measured against a high-precision reference at stated seeds and case counts, with a margin over the fit, not proved for every input. May such a bound be published as a stated accuracy in the handbook and release reports?

CS-597's suite fits each sampled bound on one sample and checks it on a separate one (bound at least 1.5 times the fit's largest error), and every sampled statement names its check sample and case count. Proved bounds (Gappa or FPTaylor) come later with F4. Agreement between two computations is never called accuracy; these bounds are against a reference.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Yes, labeled sampled: Published with the sample and the measured maximum, and moved to proved as F4 lands.
- B. B. Only derived and proved bounds: Sampled bounds stay internal evidence until proved.
- C. C. Sampled only beside a proved one: A sampled bound appears only where a proved bound for the same formula is also published.

Recommended: A. Yes, labeled sampled. Users get honest, labeled figures now, and each one says how it was shown; F4 upgrades them.

If unanswered by 2026-12-08T12:00:00Z: B. Only derived and proved bounds.

## Answer

The owner chose A through the question tool on 2026-12-05.
