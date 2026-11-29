---
id: CS-1525
title: "Merge CS-517, the agent system's pages in Dyno: the merge queue, quotas, the controllers' steps and token ledgers"
kind: decision
state: done
created: 2026-11-29
project: CS-389
decider: owner
answer: "A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up."
answered_at: 2026-11-29T16:11:40.839Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-517 into main? Dyno gains an Agents view: the merge queue, quotas, each controller's steps (paused, stalled, resumed, with hitld's codes and gate reasons) and token ledgers, with a lower-bound note on token counts and a double-count note where an item sits under two milestones.

Its review found four Importants; one round fixed all four (the controllers' shapes against hitld's enums and gate reasons, the token caveats, a Read again button that is never disabled and announces its state, and the dark theme's tokens), and its checks ran after your pause lifted for queue work. A scoped check found no Important; two Minors go to a follow-up (a Read again click during a poll's read is ignored with no status; a gate reason over 600 characters can lose its tail). Checked by the orchestrator on its replay on main's tip (changed lines identical to the branch's). It joins the next merge train, which runs the train's affected tests and the always-run set.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges.

Recommended: A. Merge it. Its review's Importants are fixed and checked.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
