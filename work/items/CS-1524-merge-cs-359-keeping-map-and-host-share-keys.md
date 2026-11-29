---
id: CS-1524
title: Merge CS-359, keeping map and host share keys out of builds, results, logs and URLs
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: "A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up."
answered_at: 2026-11-29T16:06:38.040Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-359 into main? Share keys have one source: headless dev servers read them as undefined, from a copy of the env files without them, and with them taken out of the process environment while Vite reads its config; only the pages that need a key read it, seeded value first. Keys are typed into a text input masked with CSS, with autocomplete, spellcheck and autocapitalize off. The dyno skill says a key goes 'never in a build, a result, a log, or any URL but the provider's own request', your words.

Your three answers ('All three') are built. Its Opus scoped check found no new way for a key to reach a build, a result, a log, a URL, a screenshot or test output, and no Important. One check is yours by hand before or after the merge: whether Chrome offers to save the key from the masked field (the report has the steps). Minors for a follow-up: suite coldstart --roots' child servers sit outside the one key source though they load no keyed content, so the handbook's sentence says too much; the masked field allows copy and cut; a failed env copy leaves its temporary folder behind. Checked by the orchestrator on its replay on main's tip (changed lines identical to the branch's). It joins the next merge train, which runs the train's affected tests and the always-run set.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train and merges with merge-item.sh once the train's tests pass; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges.

Recommended: A. Merge it. Your three answers are built and its check found no leak.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
