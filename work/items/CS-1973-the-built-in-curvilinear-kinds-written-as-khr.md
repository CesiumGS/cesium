---
id: CS-1973
title: The built-in curvilinear kinds written as KHR_interactivity graphs, checked against CS-1932's hand-written forms
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-59, CS-1908, CS-1932, CS-1969]
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 14.1, item 5. It can come before CS-1974 and CS-1975. Its programs run on the GPU only once CS-1911's interpreter exists. CS-1911 isn't a need: the graphs and programs are checked on the CPU first.

## Done when

- The built-in curvilinear kinds are written as KHR_interactivity graphs: the shared record's graphs, and the interpreter programs the executor runs for warped content.
- Each is checked against CS-1932's hand-written form.
