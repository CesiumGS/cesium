---
id: CS-1530
title: Merge CS-89, dedicated worker groups onto Jobs
kind: decision
state: done
created: 2026-11-29
project: CS-12
decider: owner
answer: "A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up."
answered_at: 2026-11-29T16:11:48.337Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-89 into main? Jobs gains dedicated worker groups: worker loss and busy state are per group, the app group has its own watchdog, a message error ends its worker, a cancel to an ended worker no longer starts a new one, and Jobs.submit throws on a group with no workers. CustomShader.fromSlang keeps a deprecated jobs option, as you answered, until CS-1403.

Its review's Importants were fixed in one round, and its checks ran after your pause lifted for queue work; npm run surface shows no change from this branch (the jobs option is a field, not a surface name). The Moon map keeps a seam for CS-808's data branch. A scoped check found no Important. Checked by the orchestrator on its replay on main's tip (changed lines identical to the branch's). It joins the next merge train, which runs the train's affected tests and the always-run set.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges.

Recommended: A. Merge it. Its review's Importants are fixed and checked, and the public surface is unchanged.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
