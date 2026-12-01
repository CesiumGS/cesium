---
id: CS-1715
title: Merge CS-1704, the Viewer's content warning says why a piece didn't load and what to do
kind: decision
state: done
created: 2026-12-01
project: CS-191
decider: owner
answer: "A. A. Merge it: It merges now; a host application can read the warning's role and reason to offer its own fallback."
answered_at: 2026-12-01T19:07:36Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1704 into main? When a default content piece (terrain, imagery, night lights, the Moon map) fails, the expanded warning now says which piece, why in a few words, and what to do: ion refused the token (check the token), the asset isn't in the token's account (add it, or use a token whose account has it), or the network couldn't reach it (try again); anything else names the piece only, as before. The collapsed line is unchanged. It never shows a URL, asset ID, token or response text. Public API additions: ViewerWarning gains optional role and reason (both @experimental); the ui entry (and cesium/ui) exports the ContentRole and ContentFailureReason types (@experimental); @cesium/core/internal, the lockstep-only entry, gains failureOf and httpError. No engine-level fallback token was added.

The reason comes only from the status the request path saw, and only ion's account lookup can say "refused" or "not in the account": an Opus review found that later requests (a plain terrain URL, Bing's metadata, ion's tile map) were being blamed on the token or the account, and that is fixed and tested. The Opus review found nothing that widens trust or secrets; every message keeps its old text and no URL or token. Train VVV passed the type check, the scans and the full suite. The notice was checked in both themes, at 380 px, by keyboard. Changeset: minor for @cesium/ui and cesium, patch for @cesium/core and @cesium/ion.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges now; a host application can read the warning's role and reason to offer its own fallback.
- B. B. Merge without the public fields: A round keeps the better messages but drops role, reason and the two exported types from the public API, then it comes back to you.
- C. C. Hold it: The warning keeps naming the piece only.

Recommended: A. Merge it. It tells the reader what went wrong and what to do without exposing anything, and the fields are marked experimental.

If unanswered by 2026-12-03T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.
