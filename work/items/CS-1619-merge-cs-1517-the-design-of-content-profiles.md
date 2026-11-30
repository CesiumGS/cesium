---
id: CS-1619
title: Merge CS-1517, the design of content profiles and resolvers, with request handling left to its own design item
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next merge train; CS-269's round 2 can start from it."
answered_at: 2026-11-29T21:57:46.875Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1517's design into main? docs/design/content-profiles.md designs content profiles and resolvers for every host: a profile is data (its resolvers and globe roles), ionProfile({ token }) is one option away, a Viewer with no content shows the offline profile and makes no content request, defineResolver and checkResolver give any host's resolver the engine's checks, a Credential carries a module-private brand, and a local folder is served under an unguessable origin to requests whose parent is on it. Its 'Credentials and requests' section records only your decided choices (CS-1585 as amended: addresses as given; same-origin inheritance plus a template's own {s} hosts; header credentials scoped by origin; Credential.query gone; same-origin cookies and no-referrer; one display rule; service policy as host adapters through one hook). How requests apply them is left to 'One request path: the design', with every round's findings kept in an appendix as inputs, not commitments. CS-269's round 2 needs only this design.

Eight rounds. Your two step backs (credentials-first-principles.md, credentials-step-back-2.md) set the choices; rounds 3 to 7 kept designing the request path's internals here, and on your 'FIX IT RIGHT' round 8 cut them out to their own design item. Its check, under your scope fence, found no Important; I assigned Credential.query's removal to the request-path implementation item and fixed two wordings on the branch. Follow-ups for the main session: 'One request path: the design' (it files its implementation item), and ion's credential adapter on the request path's hook (needs CS-269 and that item).

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train; CS-269's round 2 can start from it.
- B. B. Hold it: Nothing merges; CS-269 stays held.

Recommended: A. Merge it. What it commits is checked clean, and the part that kept failing is now its own design item.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
