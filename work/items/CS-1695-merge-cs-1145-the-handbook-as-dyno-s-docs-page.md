---
id: CS-1695
title: Merge CS-1145, the handbook as Dyno's Docs page
kind: decision
state: done
created: 2026-11-30
project: CS-389
decider: owner
answer: "A. A. Merge it: It joins the next train and merges if green; then the pause is complete and the bundle can be made."
answered_at: 2026-12-01T02:20:55Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1145 into main? The handbook's 26 tabs become a Docs page in Dyno's rail (#/docs), with the same content and figures. 'Export one page' builds a light, self-contained HTML file for outside readers (3.9 MB, checked by hitld publish check; the measured values stay, as you chose). The reel is gone: Dyno shows a live viewer that starts on request and needs no token, and the export shows a screenshot and how to run Dyno, as you said. It retires npm run handbook, handbook:dev and handbook:serve, updates AGENTS.md's handbook section, the dyno skill and CI's handbook job (figure build, tsc -p handbook, and the export; only the private-term check skips on a runner), and fixes the empty API reference (CS-1660's bug, now 1,076 symbols). AGENTS.md, .claude, CI and package.json scripts are why this needs your word.

Three rounds and two Opus reviews on the real page: every Important closed (Dyno's servers no longer build the figures at start or during a measurement, the export endpoint refuses while Dyno measures, an unchecked export is never offered, the polish items at 380 px). The export's screenshot was checked by eye: the sample truck only, no token, account or path. After the merge: you stop your 5199 server when you agree (npx @cesium/dyno serve stop handbook --owner, from the main checkout); the local .claude/launch.json's handbook entries can go; ~/.cesium-bench/handbook-reel can be deleted. No dependency is added.

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next train and merges if green; then the pause is complete and the bundle can be made.
- B. B. Hold it: The handbook stays a static build on 5199; the bundle goes without the Docs page.

Recommended: A. Merge it. It does what you asked, with both reviews' Importants closed and nothing private in the export.

If unanswered by 2026-12-02T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
