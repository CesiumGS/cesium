---
id: CS-1738
title: Pin LF line endings for every checkout in .gitattributes?
kind: decision
state: done
created: 2026-12-02
project: CS-609
decider: owner
answer: "Yes, pin LF (Recommended): One line in .gitattributes; every checkout gets LF, so no future reader trips on CRLF; editors on Windows handle LF fine."
answered_at: 2026-12-03T03:14:41Z
answered_via: question-tool
answered_by: owner
---

## Question

`.gitattributes` says `* text=auto`, and only `package.json` is pinned to LF, so git for Windows checks text files out with CRLF. That broke `scripts/handbookData.mjs` on the owner's Windows clone until CS-1705 made its readers accept CRLF.

## Options and recommendation

- A. Pin LF: `* text=auto eol=lf`.
- B. Leave as is, and readers keep tolerating CRLF.

Recommended: A.

## Answer

A, in the front matter. CS-1739 makes the change.
