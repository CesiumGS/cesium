---
id: CS-1875
title: "Which Deno does CS-1782's spike install, since 2.9.8 isn't on npm?"
kind: decision
state: done
created: 2026-12-05
project: CS-1456
decider: owner
answer: "2.9.6 from npm (Recommended)"
answered_at: 2026-12-05T08:36:31Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1832 approved Deno 2.9.8 for CS-1782's spike, but npm's newest deno is 2.9.6. The spike's needs (WebGPU, workers, createImageBitmap) date from 2.8 or earlier. Options: 2.9.6 from npm; 2.9.8 from Deno's own release channel; wait for npm.

## Answer (the owner, 2026-12-05)

"2.9.6 from npm (Recommended)", through the same spike-only package.json.
