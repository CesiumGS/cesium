---
id: CS-1585
title: How should content credentials work, after CS-1517's step back?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T17:50:48.966Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1517's second round moved credential parameters out of content URLs into `Credential.query`, and broke presigned children and ion's external 3D Tiles assets. The owner: "ok i think we need to take a big step back here and think about how all of this should work based on best practices from other projects, the web, first principles, etc. this feels messy and structurally wrong that we keep fighting with this design. let's find a more elegant way of dealing with all of this".

The diagnosis: one mechanism, finding token-looking names in URLs, did three jobs at once (how a request is addressed, what authority it carries, what the engine may print), and a list of names misses tokens under other names. Mature engines (CesiumJS's Resource, MapLibre, three.js, 3DTilesRendererJS) never edit a content URL's query; they add only what the format says a child inherits.

Sub-question inside A: does a child inherit its parent's query only on the parent's origin, or across origins as CesiumJS does?

## Options and recommendation

- A. Addresses as given, authority in scoped headers, redaction by construction. The engine never edits a content URL beyond the format's own inheritance (the child's keys win). Credentials are headers with an origins list and a renew function, and `Credential.query` goes. One display function elides every query value in anything the engine prints. Engine fetches default to `referrerPolicy: "no-referrer"` and `credentials: "omit"`. A 401 renews once per origin; an expired presigned child recovers by re-fetching its parent. Workers never hold authority.
- B. Keep CS-1517's structure and fix its two Importants: add a credential's query only where a URL lacks the name, and move ion's external key into a Credential.
- C. One host request hook as the only seam, plus redaction, as MapLibre's `transformRequest` does.

Sub-question: same origin only (today's 2.0 `resolveUri`), or across origins.

Recommended: A, with same-origin inheritance. It removes the name list and every place that edits a URL, the class of failure both rounds hit; both open Importants and round 1's log leak go away by construction. Same-origin means a key never reaches another host by inheritance, and Google's and ion's children are on the root's origin.

## Answer

Recorded in the front matter once answered.

The owner, on 2026-11-29, through the question tool (asked in both the chief of staff's and orch-11's sessions, with the same answers): "A: addresses as given (Recommended)", and on the sub-question "Same origin only (Recommended)".

## What follows

CS-1517's round 3 rewrites the credentials sections of `docs/design/content-profiles.md` and `docs/design/trust-boundary.md` to A. A small engine item under the fetch seam's project carries the display function, the no-referrer and omit defaults, and Bing's key in its root URL. CS-269 stays held until CS-1517 merges, and its steps shrink to match.

## Note (2026-11-29, two amendments from CS-1517's round 3)

The owner answered two more questions in orch-11's session through the question tool:

- "Tiles inherit the root (Recommended)": a URL template's tiles (terrain and imagery) count as the root's children and take the root's query keys they lack, same-origin only. Imagery identity ignores the query, and a renewing query key (a WMTS key, say) renews by resolving the root again. `Credential.query` still goes. Passed over: keeping `Credential.query` for template sources.
- "Same-origin default (Recommended)", amending A's "omit": engine fetches keep the browser's `credentials: "same-origin"`, so content behind a same-origin cookie keeps loading. `referrerPolicy: "no-referrer"` stays, and an origin rule can still say include or omit. Passed over: omit as chosen, with a referrer field on origin rules.

## Note (2026-11-29, a renewable root)

CS-1517's round 4 check found that renewing a template's key "by resolving the root again" can't be built yet and misfires as written. The owner, in orch-11's session through the question tool: "Renewable root (Recommended)". The root is a URL plus an optional renew function, coalesced per generation like `Credential.renew`. Only a 401 on a request that carried the root's keys renews, and it renews the credential or the root, never both. A 403 or 400 goes to the expired-child item.
