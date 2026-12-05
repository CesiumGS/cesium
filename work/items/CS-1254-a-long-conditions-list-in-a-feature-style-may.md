---
id: CS-1254
title: A long conditions list in a feature style may exceed the WGSL parser's nesting depth
kind: work
state: planned
created: 2026-11-24
project: CS-10
---

> **Proposal.** Source: CS-55's review, relayed by orch-11 (2026-11-24). Why now: the default inline style path nests one `select(` per condition (`packages/core/src/scene/FeatureStyle.ts`, line 207, unchanged since c22476c673), so a long conditions list may exceed the parser's depth. WGSL's limit of 127 is on brace nesting; the parenthesis depth limit is Tint's own. Likely a bug on main today; not reproduced yet. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A Lab row draws a style with a long conditions list (hundreds of conditions) and states whether Chrome compiles it.
- If it fails, the style path emits a flat form (a chain of `if` statements, or a balanced tree of `select`) that stays under the limit, with a test at the longest list the row found.

## Note (2026-12-05, committed)

Committed into CS-419 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
