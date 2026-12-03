---
id: CS-1740
title: Gallery examples that load ion assets themselves warn when it fails, and Dyno retries public ones with the evaluation token
kind: work
state: planned
created: 2026-12-02
project: CS-199
---

## Done when

- The vertical-exaggeration and transform-graph examples (and any other example that loads an ion asset itself, which the item lists) show why an ion load failed, through the Viewer's warning with its role and reason (CS-1704), never failing silently. The message names no URL, asset ID or token.
- In Dyno's gallery, an example's own public ion assets (for example OSM Buildings, 96188) retry with the evaluation token after a 401 or 404, the same way as the gallery's public samples (CS-1713). Default content keeps the account's token first (CS-1703, the owner's "Account first for defaults").
- Examples keep to the public API. If the retry needs anything past it, the item records that for the API review.
- Checked with a token whose account lacks the asset, on the executor's own server, never 5190, and with no token visible.

## Notes

From CS-1703's executor (2026-12-01): with a refused account token, these two examples load ion 96188 themselves and get a 401, with no evaluation retry and no warning. The owner, 2026-12-02: "Yes, warn and fall back".

Not decided here: an engine-level fallback token.
