---
id: CS-1977
title: "Application functions written as KHR_interactivity graphs: a build-time unplugin compiler for restricted JavaScript, the runtime parse for development, and a builder API"
kind: work
state: planned
created: 2026-12-05
project: CS-17
needs: [CS-1976, CS-1969, CS-1970]
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 14.1, item 4, widened by CS-1970's answer, "Both".

## Done when

- An unplugin build plugin compiles restricted JavaScript to a KHR_interactivity graph with its extension object before minification (`hypot` as `math/length`; `expm1` and `log1p` as guarded formulas).
- The runtime parse stays for development.
- A builder API writes the same graphs.
- All three are checked on the shared record.
- This narrowly reverses CS-1538 B.
