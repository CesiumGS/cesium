---
id: CS-1300
title: Find what holds the GPU's busy share near 37 percent with no measurement running
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-1179]
---

> **Proposal.** Source: CS-1179's report (Dyno's quiet rule), relayed by orch-11's report audit (2026-11-24). Why now: the GPU's busy share held near 37 percent for hours with no measurement running, from a source not found; under the new rule that alone keeps a measurement waiting. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The source of the GPU's busy share with no measurement running is found, or the investigation's steps are recorded with "can't tell".
- If it is our own work, it stops or yields to measurements; if not, the quiet rule's GPU bar accounts for it, backed by a noise test.

## Note (2026-12-05, committed)

Committed into CS-478 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.

## Note (2026-12-05, a likely source)

On 2026-12-05 the GPU held at 36 to 38 percent for hours with no measurement running, as described here. The source was macOS's animated aerial screensaver (`Ventura.appex`, with `WallpaperAerialsExtension` and `VTDecoderXPCService`) and Photos' `mediaanalysisd`: when the screensaver process ended, the GPU fell to 11 percent and the hold cleared. Not this project's work. The owner's ruling the same day: for measurements the GPU bar keeps counting it (GPU work isn't preemptible the way utility-priority CPU daemons are), and CS-1917 stops it from pausing CPU work. Whether the 2026-11-24 load was the same can't be told now.
