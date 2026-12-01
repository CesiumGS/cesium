---
id: CS-1703
title: Dyno's gallery falls back to the evaluation token for the default content an account's token can't reach, as the viewer does
kind: work
state: done
created: 2026-11-30
project: CS-199
claimed_by: orch-11-CS-1703
---

## Done when

- Dyno's gallery (`bench/suite/views/Examples.tsx`, and `bench/suite/exampleDriver.ts` for runs) gives the Viewer's default content (terrain, imagery, night lights and the Moon map: `ContentRole` in `packages/ui/src/viewerContent.ts`) a second ion resolver with the evaluation token, as the viewer page does (CS-1701, `bench/suite/views/viewerHost.ts`). A piece the account's token gets a 401 or 404 for retries with the evaluation token, read through CS-1701's `virtual:dyno-evaluation-token`.
- With a token whose account lacks the public assets, every gallery example loads with no "Some of the default content didn't load" warning. A test or Dyno run covers it, and the report names each piece and which token loaded it.
- If the fallback needs a change in the Viewer's content profile (`packages/ui`) rather than in Dyno, the report says so, and the change is the smallest that does it, with `npm run surface` if exports change.
- The token goes nowhere visible. Checked on the executor's own server, never 5190.

## Notes

The owner, 2026-11-30, on the Windows machine: "i'm seeing a 'some of the default content didn't load' error in the gallery examples", and "i have an .env.local, but i'm using a different ion account than this one, with a different token". On the Mac, with the Mac's token, the vertical exaggeration example shows no warning. So the Windows account's token can't reach a public piece of the default content, and the gallery has no evaluation-token fallback. The owner chose "Fix it now (Recommended)", during the pause.

Not decided here: the content profile's design (CS-269); time to first pixel (CS-1702).
