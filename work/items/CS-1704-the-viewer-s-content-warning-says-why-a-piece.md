---
id: CS-1704
title: "The Viewer's content warning says why a piece didn't load and what to do: refused, not in the account, or unreachable, with the role and never the URL or token"
kind: work
state: done
created: 2026-11-30
project: CS-191
claimed_by: orch-11-CS-1704
---

## Done when

- A `contentFailed` warning (`packages/ui/src/Viewer.ts`, `viewerGlobe.ts`, `viewerContent.ts`) says which piece failed (terrain, imagery, night lights, Moon map), why in a few words, and what to do. The reasons:
  - ion refused the token (401 or 403): check the token;
  - the asset isn't in the token's account (404): add the asset to the account, or use a token whose account has it;
  - the network couldn't reach it: try again;
  - anything else: the piece's role only, as today.
- It still never shows the reference, the URL, the token or the raw error, as `contentFailedMessage` promises today. The reason comes from the status the request path (CS-1626) saw, never from text in the response.
- The warning's shape for applications: `ViewerWarning` may gain a `reason` field (for example `"refused" | "notInAccount" | "unreachable" | "other"`) and the role, so a host can offer its own fallback. That's a public API change: `npm run surface`, `api/surface.txt`, and the merge comes to the owner.
- The notice's collapsed line stays short; the expanded one carries the reason and the action. Checked in both themes, at 380 px, by keyboard and with a clean console.
- Tests plant each status for each role and check the message, and that no URL, asset ID or token appears in it.

## Notes

The owner, 2026-11-30, after adding the public assets to their second ion account made "Some of the default content didn't load" go away: "we should still give a better warning or fallback". The fallback for Dyno's gallery is CS-1703 (the evaluation token, Dyno only). This item is the engine's warning, which every host sees. Whether the Viewer itself should fall back to a public token is not decided here: the engine ships no evaluation token of its own, and that's a public commitment for the owner.

Not decided here: an engine-level fallback token; ion's content profile design (CS-269); Dyno's gallery fallback (CS-1703).
