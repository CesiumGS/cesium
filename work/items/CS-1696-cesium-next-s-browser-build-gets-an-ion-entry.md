---
id: CS-1696
title: @cesium/next's browser build gets an ion entry that shares core's chunks, so a host's ion asset tokens and their renewal reach the engine's own fetches
kind: work
state: done
created: 2026-11-30
project: CS-191
claimed_by: orch-11-CS-1696
needs: [CS-1697]
---

## Done when

- `scripts/build/browser.mjs` builds `cesium-next-ion.mjs` beside the other entry points (time, frames, crs, measure, ui, gpu), in the same build, so it shares core's chunks: one copy of the request path (CS-1626), credentials and the fetch provider across `cesium-next.mjs` and `cesium-next-ion.mjs`.
- A test fails if the browser build's ion entry, or any other entry, carries its own copy of the request path or the credential code: for example, by checking that the code defining them is in exactly one file of `dist/browser/`.
- A host that loads the engine from the browser build and imports `resolveIonAsset` and `IonAsset` from the ion entry gets one fetch path. An ion asset token that renews (ion's asset tokens expire after about an hour) reaches the engine's own requests, shown by a test with a fake ion endpoint and fake timers: after renewal, the engine's tile requests carry the new token, and the old one never reappears.
- The same holds for a host that bundles the npm packages with Vite: a fixture app imports `@cesium/next` and `@cesium/next/ion`, and its build holds one copy of the request path.
- `docs/hosts/` says which import a host uses for ion, `@cesium/next/ion` or `@cesium/ion`, and why, and that the two never mix with a second copy of the engine.
- The browser build's header comment, the packed checks and `npm run surface` (if exports change) are updated in the same change.

## Notes

From a host application's need, relayed by the owner on 2026-11-30, before the next bundle: today `@cesium/next/ion` is reachable only through the npm packages, and `@cesium/next`'s browser build has no ion entry. A host that loads the browser build and imports ion lazily gets a 121 KB chunk holding a second copy of core's fetch and credential code. So ion's token renewal probably doesn't reach the engine's own fetches. That isn't verified, and this item verifies it.

The owner asked for this before the bundle (2026-11-30), so it runs during the pause.

Not decided here: the request path's design (CS-1626, merged); credentials for other providers (CS-1585); ion as a swappable module beyond this entry (CS-269).

## Note (2026-11-30, after the umbrella's rename)

The owner chose to rename the umbrella with this item (CS-1697, which this item needs): read `@cesium/next` above as `cesium`, `@cesium/next/ion` as `cesium/ion`, and `cesium-next-ion.mjs` as `cesium-ion.mjs`.
