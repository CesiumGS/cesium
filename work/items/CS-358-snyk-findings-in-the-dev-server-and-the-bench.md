---
id: CS-358
title: Snyk findings in the dev server and the bench suite
kind: work
state: planned
created: 2026-11-13
project: CS-199
---

## Done when

Path traversal and error leaks in the dev server's file endpoints, DOM XSS in the parity pages and bench suite, the open redirect in `limitsTier.ts` and the missing rate limits are fixed; a Snyk rescan shows only false positives, each explained.

Detail: `docs/design/shaders.md`, "To fix (r60)"; `docs/design/bodies-frames-and-engineering-coordinates.md`, "Carried forward from the frames example" and "from frames plan 4b".

Was `priority: high` until 2026-11-14; order now comes from what each item unblocks.

## Note (2026-11-25)

A Snyk rescan by orch-11 still flags the dev server's file endpoints. In `vite.config.ts`, lines 278 and 310 read and write a file named by the request body (`readFileSync`, `writeFileSync`), and lines 315 and 358 return the exception text to the client. These are dev server only, but any page the dev browser opens can post to localhost, so the fix confines every file name to an allowlisted folder and returns a fixed error message.
