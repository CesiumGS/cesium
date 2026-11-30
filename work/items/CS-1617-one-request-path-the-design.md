---
id: CS-1617
title: "One request path: the design"
kind: work
state: done
created: 2026-11-29
project: CS-191
claimed_by: orch-11-CS-1617
---

> **Planned** from CS-1517's round 8, relayed by orch-11 on 2026-11-29, under the owner's "Owner first, less policy" (CS-1585's notes): one request path that every engine fetch goes through, built as its own item, designed by one designer against the code.

## Done when

- First, a design note made against the code, using `docs/design/content-profiles.md`'s appendix "Inputs to the request-path design" (every check's findings from CS-1517's rounds) as its inputs.
- The note decides, against the code: what a content's requests share; where the `onAuthFailure` hook lives and what its answers may be; the retry's bound; what loaders and workers keep (no keyed URL); and the display function's output. It applies the owner's credential choices on CS-1585: addresses as given, header credentials scoped by origin, same-origin cookies by default, no-referrer, inheritance on a template's own hosts, `Credential.query` removed.
- It files its own implementation item: "One request path: every engine fetch goes through one function that applies the owner's credential choices". That item replaces every earlier request-path item text, and CS-279, CS-1565 and CS-1618 need it.

## Not decided here

- Building the request path: its implementation item, filed by this design.
- Content profiles, resolvers and the local folder provider: CS-1517 and CS-1565.
- ion's own adapter: CS-1618.
- Trust for fetched shader content: CS-1587.
