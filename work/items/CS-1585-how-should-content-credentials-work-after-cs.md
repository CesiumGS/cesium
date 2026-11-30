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

## Note (2026-11-29, the second step back)

CS-1517's round 5 check found new Importants again. The owner, in orch-11's session: "ok this credentials thing is a mess. let's take a huge step backwards and think through this from first principles again. why does this keep ending in patch chains?" Then, through the question tool:

- "Template's own hosts (Recommended)": a template's tiles inherit the root's keys on every host the template names through its `{s}` subdomains, and nowhere else.
- "Owner first, less policy (Recommended)", on orch-11's credentials-step-back-2 note: first, one request path that every engine fetch goes through. It alone applies the format's inheritance (a template's own hosts included), scoped header credentials, one bounded retry and the display rule, and loaders never keep a keyed URL. Service renewal and expiry go to one host hook, `onAuthFailure`, which may return new headers or a new root. CS-1517 goes back to profiles and resolvers; the renewable root and the expired child's climb to its parent leave the design. Passed over: the host owns all of it; keep going.

This supersedes the earlier "Renewable root" note and round 5's three display and template items, which are not filed; CS-1517's round 6 names the request-path item.

## Note (2026-11-29, CS-1517's round 6)

CS-1517's round 6 check found two Importants: where each content's current root and its `onAuthFailure` hook live, and the origin scope of the hook's headers. The owner, in orch-11's session: "Fix both in full", over merging with the record left to the request-path item.

## Note (2026-11-29, CS-1517's round 7)

CS-1517's round 7 check found another Important (the hook's answer is one value per content, but scoped per origin). The owner, in orch-11's session: "ok wtf, why are we still having problems with credentials? didn't we come up with a better design here? did we get things out of order? do we still need this PR? FIX IT RIGHT".

The cause: after "Owner first, less policy", CS-1517 kept designing the request path's internals in its own text instead of leaving them to the request-path item, so each check found the next internal question. The fix: CS-1517's round 8 cuts its credentials sections to the owner's decided choices and a pointer, moving the rest, with every check's findings, into an appendix of inputs. The request path becomes a design item of its own, owned by one designer, and CS-1517 is checked on profiles and resolvers only.

## Note (2026-11-29, a tile's identity)

The owner, in orch-11's session through the question tool, during CS-1617's design: a tile's identity is its "Own address (Recommended)". A query the tile's own URL carries counts; keys and sessions inherited from the root, and a new root after a renewal, don't. The literal reading (ignoring every query) was passed over. `docs/design/request-path.md` builds this reading.

## Note (2026-11-29, expired presigned children)

CS-1617's review found that `onAuthFailure` can't recover an expired presigned child address, as the second step back had assumed: no credential or root query can re-sign a child's own signed URL. The owner, in orch-11's session through the question tool: "Stated limit (Recommended)". The refusal stands and is reported, and a host whose service presigns children reopens the content; CesiumJS has the same limit. Services whose signature rides the root's query are covered by a new root. Passed over: re-fetching the parent.
