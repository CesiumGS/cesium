---
id: CS-1701
title: "Dyno's evaluation-token fallback works again: 1.x's public token is read so Vite can't pre-bundle it, and a missing token fails loudly"
kind: work
state: done
created: 2026-11-30
project: CS-199
claimed_by: orch-11-CS-1701
---

## Done when

- `DEFAULT_ION_TOKEN` (`bench/suite/ionToken.ts`) is read from the pinned 1.x's `Core/Ion.js` in a way Vite's dependency optimizer can't turn into a module: for example, `cesium-engine-oracle` excluded from `optimizeDeps`, or the token served by a small dev-server plugin from `pinned1x()`. Today the `?raw` import is pre-bundled (`/node_modules/.vite/deps/cesium-engine-oracle_Core_Ion__js_03f_raw.js`), so the regex finds nothing and the token is `undefined`.
- A missing evaluation token is never silent. Dyno says so where the fallback would have run (the viewer's error and Problems), and a test fails if the pinned 1.x's token can't be read, without printing it.
- On the dev server, `#/viewer?asset=75343` (New York City buildings, not in a personal account) loads: the account's token gets a 404, and the viewer retries with the evaluation token (`deniedRetry`, `bench/suite/views/viewerHost.ts`). The city-lights fallback (`IonTmsImagery.fromIon(3812)`) and the other places that read `DEFAULT_ION_TOKEN` (`bench/hitch.ts`, the Lab's public assets) are checked the same way.
- The token never goes into a URL, a log, test output or a screenshot (AGENTS.md).
- Checked on the executor's own Dyno server, never 5190.

## Notes

The owner, 2026-11-30, on their 5190 Dyno: "ok i think we broke something" (NYC buildings: "ion asset 75343: endpoint request failed (404)"). The chief of staff traced it in its own tab: the request goes to `https://api.cesium.com/v1/assets/75343/endpoint` with the account's token (the same token Dyno's settings hold), and ion answers 404. The same token loads assets 1, 96188 and 2275207, so the engine and the request path (CS-1626) are fine. The fallback to the evaluation token didn't run because `DEFAULT_ION_TOKEN` is `undefined` in the page, since Vite pre-bundled the `?raw` import. Likely trigger: a dependency re-optimization after today's config and lockfile changes (CS-1145's `optimizeDeps` entries, CS-1697's lockfile). Not confirmed which one.

The owner chose "Fix it now (Recommended)", during the pause.

Not decided here: ion's content profile and resolvers (CS-269); the request path (CS-1626).

## Note (2026-11-30, the iModel samples too)

The owner: "and fix the imodel loading too, i think the itwin of the stadium gave a similar error in the viewer". In the chief of staff's tab, the two demo iModels (the share-key mesh exports `669dde67…` and `f856f57d…`) load. Every public ion sample outside the account's assets fails with the same 404 and no fallback: 40866, 69380, 2464651 (BIM design model), 2887123, 2887129, 4665927 and 1670818. These include the iModel-backed design models, so the stadium is most likely one of them. Added to the done-when: every entry of `ION_ASSETS` (`bench/suite/views/viewerHost.ts`) and both `IMODELS` load in the viewer on the executor's own Dyno server with a personal token that lacks them, and the report lists each with its result. If an iModel still fails after the token fix, the report gives its error, and it's fixed in this item if the cause is in Dyno.
