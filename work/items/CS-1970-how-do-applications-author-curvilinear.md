---
id: CS-1970
title: How do applications author curvilinear functions, now that KHR_interactivity graphs are the form?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Both: restricted JavaScript compiled to KHR_interactivity graphs at build time by one unplugin plugin (Vite, Rollup, esbuild, webpack), before minification, with the runtime parse kept for development and unbundled pages; plus a builder API for code that makes functions at runtime. The graph is the contract; each viewer writes its own sugar"
answered_at: 2026-12-06T00:50:28Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 13.4, relayed by orch-11. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05. Basis: public commitment (the API applications write in) and rule change (option A narrowly reverses CS-1538 B's drop of the writer).

## Question

Restricted JavaScript (the owner's decision 1 of 2026-11-11) was the form; `KHR_interactivity` is now (CS-1935). Does the JavaScript stay as sugar that writes a graph? Files from tools are read under every option (the note's section 9).

## Options and recommendation

- **A (recommended):** restricted JavaScript as sugar: today's API, parsed as today, written to a KHR graph by a narrow writer for functions only. `hypot` is written as `math/length`; `expm1` and `log1p` have no node and are written as guarded formulas over `exp` and `log` (within 2 ulps of V8's in a quick check) or as `BENTLEY_` operations. This narrowly reverses CS-1538 B (the writer was dropped).
- **B:** a builder API: typed calls that build the graph. A new public API, and verbose functions.
- **C:** tools only (files). Today's API and its users change; small maps need a tool.

## Answer

Asked through the question tool, the owner first asked "what do other engines do here?", then "oh will minification screw up JS as sugar? that might rule it out and put use towards TSL style. is there a way to get the best of both worlds here? per-viewer sugar that creates that KHR_interactivity graph?". Offered the build plugin, a TSL-style builder, or both, the owner chose "Both" on 2026-12-06. It narrowly reverses CS-1538 B (a writer for functions only).
