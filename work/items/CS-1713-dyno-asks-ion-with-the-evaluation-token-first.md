---
id: CS-1713
title: Dyno asks ion with the evaluation token first for its public samples, so they load in one round trip
kind: work
state: planned
created: 2026-12-01
project: CS-199
---

## Done when

- For Dyno's own public sample list (`ION_ASSETS` in `bench/suite/views/viewerHost.ts` and the gallery's public assets), the first ion request uses the evaluation token (CS-1701's `virtual:dyno-evaluation-token`), so a public sample loads in one endpoint round trip, not two (a 404 with the account's token, then the retry).
- Content outside that list keeps asking with the account's token first, as today. The account's token is never sent where the evaluation token would do, and the evaluation token never reaches anything but ion's public assets.
- CS-1702's run measures NYC buildings before and after, with run IDs.
- The token goes nowhere visible.

## Notes

From CS-1702's breakdown (Run 2026-12-01T17-42-53-745Z-mac-apple (CS-1702)): ion's two round trips plus the root are about two fifths of NYC's time to first pixel in the production build, over half warm. It touches token handling, so it was the owner's: the owner, 2026-12-01, chose "Eval token first in Dyno".

Not decided here: the engine's own token handling (CS-1626, CS-1704); an engine-level fallback token.
