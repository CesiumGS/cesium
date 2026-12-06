---
id: CS-1943
title: Reference-frame answers outside the leap-second table's range (CS-1927)
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: answer and mark (Recommended): the graph answers outside the leap-second table's range, and each answer's status row says when it used the table past its expiry or before 1972; no global warning"
answered_at: 2026-12-06T00:24:01Z
answered_via: question-tool
answered_by: owner
---

## Question

When the runtime's reference-frame graph converts a time past the leap-second table's expiry (28 June 2027 for the built-in table), or before 1972 when the table starts, what should it do?

CS-1927 ports @cesium/time's leap-second table and time scales into cesium-runtime's frames crate. It is green after an Opus review, which checked all 28 steps against IERS Bulletin C 72. Past the expiry, a newly announced leap second would be missed, so answers can be off by a whole second. Before 1972 the table answers 10 s, but the real TAI−UTC was about 1.4 s in 1961, rising to about 9.9 s by the end of 1971. Today 2.0 answers and warns once, naming the expiry. The expiry test looks at the instant being converted, not at today's date. So refusing past it would also refuse every query more than about 6 to 12 months ahead, even with a fresh table: propagation, planning, and scrubbing the clock forward. Design section 5.3 already makes each answer that used outside data name its snapshot (its date) in its status row. A per-answer flag for 'outside the table' sits naturally in that row. The time side channel (CS-1828) refuses either way.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Answer, and mark each answer: The graph answers. Each answer's status row (design section 5.3) says when it used the table outside its range, past the expiry or before 1972. No global warning.
- B. B. Answer and warn once: Today's 2.0 behavior: one warning that names the expiry, and the answers themselves carry no mark.
- C. C. Refuse: The graph refuses past the expiry (and before 1972). Every future-time query more than about 6 to 12 months ahead fails even with a fresh table, including propagation, planning and a clock scrubbed forward.

Recommended: A. Answer, and mark each answer. It keeps future-time work running and tells each caller which answers rest on a guess. It costs one column in a status row the design already has, and it covers both ends of the table.

If unanswered by 2026-12-09T12:00:00Z: B. Answer and warn once.

## Answer

The owner chose A through the question tool on 2026-12-05.
