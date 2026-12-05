---
id: CS-1856
title: "A judged before-and-after verdict for example scenes (group D)"
kind: decision
state: done
created: 2026-12-05
project: CS-389
decider: owner
answer: "A: before-and-after only (Recommended): an example scene is judged only as a pair in one run, two engines or commits interleaved, with the run's own primary metric and guardrails; never budgets or history alerts"
answered_at: 2026-12-05T08:11:12Z
answered_via: question-tool
answered_by: owner
---

## Question

Should Dyno give a verdict (the plan's primary metric and guardrails) on example scenes (group D), as it does for catalog scenes? Today group D (the gallery examples, `bench/suite/catalog/dev.json`) is measured and shown but never judged: `headlineRuns` in `bench/suite/scorecard.mjs`, and suite.mjs's "no verdict: example scenes (group D) are measured, not judged". CS-1734's Zermatt runs, main against tip at ×10 with shadows, got no verdict, and people read the ratios by hand. Example pages are where rendering changes show, and they're the docs too. They stay unjudged against history because their settings change whenever the example does. Source: CS-1734's review, relayed by orch-11.

## Options

- A. Judge them only as a before-and-after pair in one run, with the run's own plan; never budgets or history alerts (recommended).
- B. Judge them like catalog scenes: verdicts, budgets and history alerts.
- C. Leave them unjudged.

## Answer (the owner, 2026-12-05)

"A: before-and-after only (Recommended)". A work item builds it.
