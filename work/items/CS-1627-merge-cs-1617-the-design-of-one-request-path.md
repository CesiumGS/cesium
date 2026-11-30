---
id: CS-1627
title: Merge CS-1617, the design of one request path for every engine fetch
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next merge train; the main session files its implementation item."
answered_at: 2026-11-30T04:08:13.933Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1617's design into main? docs/design/request-path.md, made against the code, gives the engine one owner of every request, which the credentials patch chains lacked: one function applies the format's inheritance (same origin plus a template's own {s} hosts), CS-966's origin-scoped header credentials, one bounded retry and the one display rule; each opened content has one request scope; loaders keep addresses without keys and never a keyed URL; workers hold no authority. The host's onAuthFailure answers new headers (which replace the content's credential whole on their origins) or a new root (only its query is used); refused requests share one call per origin and state, with the scope's signal only. Your answers are written in: a tile's identity is its own address, and an expired presigned child is a stated limit. It files one implementation item that moves every fetch site onto the path, with a planted test per path.

One designer, two rounds. The first review found two Importants (one canceled tile could block its origin; replacing headers by name broke a renewing credential), both fixed by smaller rules; the fix round's check found no Important, and I fixed its five one-line Minors on the branch (an item's default key, the timers' home, a release test, one missed path, a final rejection). Its fence keeps building, profiles and resolvers (CS-1517), the folder provider (CS-1565), ion's adapter (CS-1618) and shader trust (CS-1587) out.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train; the main session files its implementation item.
- B. B. Hold it: Nothing merges; the request path stays undesigned.

Recommended: A. Merge it. It is the owner the credentials work was missing, it reuses CS-966's built rules, and its checks are clean.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
