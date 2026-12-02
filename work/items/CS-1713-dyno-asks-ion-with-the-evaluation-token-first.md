---
id: CS-1713
title: Dyno asks ion with the evaluation token first for its public samples, so they load in one round trip
kind: work
state: done
created: 2026-12-01
project: CS-199
claimed_by: orch-11-CS-1713
---

## Done when

- For Dyno's own public sample list (`ION_ASSETS` in `bench/suite/views/viewerHost.ts` and the gallery's public assets), the first ion request uses the evaluation token (CS-1701's `virtual:dyno-evaluation-token`), so a public sample loads in one endpoint round trip, not two (a 404 with the account's token, then the retry).
- Content outside that list keeps asking with the account's token first, as today. The account's token is never sent where the evaluation token would do, and the evaluation token never reaches anything but ion's public assets.
- CS-1702's run measures NYC buildings before and after, with run IDs.
- The token goes nowhere visible.

## Notes

From CS-1702's breakdown (Run 2026-12-01T17-42-53-745Z-mac-apple (CS-1702)): ion's two round trips plus the root are about two fifths of NYC's time to first pixel in the production build, over half warm. It touches token handling, so it was the owner's: the owner, 2026-12-01, chose "Eval token first in Dyno".

The owner, 2026-12-01 (via the chief of staff): "Account first for defaults". The option read: "Default content everywhere (viewer and gallery) asks with your account's token first; only the public sample list goes evaluation-first. CS-1713 changes the gallery back."

The one rule: account-first for default content (the viewer page's defaults, and the gallery's terrain 1, imagery 2, night lights 3812 and Moon map 2684829, with CS-1703's evaluation-token retry after a 401 or 404); evaluation-first for the public samples (`ION_ASSETS`, and gallery examples that load one of those ids). The `dyno-ion-public` resolver takes only `ION_ASSETS` ids, and a test pins that the four default ids aren't among them.

Not decided here: the engine's own token handling (CS-1626, CS-1704); an engine-level fallback token.

**Measured (orch-11, 2026-12-02).** New York City buildings as opened, from a production build, base cabc3ffed6 (run 2026-12-02T02-40-18-007Z-mac-apple) against the tip (run 2026-12-02T02-25-36-345Z-mac-apple), four valid loads each, cold and warm. The first-pixel mode serves one tree, so base and tip are two runs, one after the other. The machine wasn't quiet: on the owner's word, the quiet bars were loosened for these runs (foreground CPU 0.35 per core, background CPU not counted, GPU 45%), excluding macOS's preemptible system work by hand, so the ratios read loosely.

- Ion's endpoint now takes one round trip instead of two on every load.
- Cold: ion and the tileset root take about 0.73 of the base's time, and the first pixel comes at about 0.88 of it, about an eighth sooner.
- Warm: ion and the root take about 0.87 of the base's time; no clear change in the first pixel.
