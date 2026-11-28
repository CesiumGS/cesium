---
id: CS-1473
title: Merge CS-507, silent fallbacks become support notices
kind: decision
state: done
created: 2026-11-27
project: CS-8
decider: owner
answer: "A. A. Merge it: It joins the next batch, and the Minors go into the placeholder-sun follow-up."
answered_at: 2026-11-28T05:18:33.589Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-507 into main? Hard limits that aren't part of a look now go through support notices: each warns once per engine, is recorded each time it starts, and throws under strict. That covers the tileset and imagery limits, checked each tick, and world capacities an app asked for and didn't get. 16-bit moments, translucency's documented fallback, now report as unsupported rather than unmet.

Its fresh review (Sonnet) found no Important and six Minors: one allocation per world per tick, test gaps, and wording. Those go to CS-1430, which moves CS-569's placeholder-sun notice to the same path. Lab parity and translucency were identical row for row against its base. The replay on main kept both sides of two additive conflicts (main's provenance field and the branch's documented field). Not done, and sent to the chief of staff as a follow-up: a support-report entry for imagery capacity, which would change the public SupportReport type. The handbook's architecture tab gains a table of the notices. Its first gates failed on a real bug: a tileset with no state (test stand-ins on main) made the tick throw. A gate fix now skips it, and a test fails without the guard. Snyk's code scan of the branch runs before this decision is filed.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch, and the Minors go into the placeholder-sun follow-up.
- B. B. Hold it: Nothing merges, and the limits stay silent or console-only.

Recommended: A. Merge it. It does what the item asks, its review found no Important, and it changes no public type.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
