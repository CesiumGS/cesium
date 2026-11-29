---
id: CS-1520
title: The request scheduler starts with a queue-aware window, so a high-latency link doesn't get dozens of requests in flight at once
kind: work
state: planned
created: 2026-11-28
project: CS-16
needs: [CS-146]
---

> **Planned** from CS-146's report (origin health), relayed by orch-11 on 2026-11-29.

The request scheduler's startup doubles its window from a zero first period, with no guard on latency. On a high-latency link, it puts dozens of requests in flight before the first answers arrive.

## Done when

- The startup is queue-aware: it grows the window from measured completions, using CS-146's per-origin latency, and never sends more than a stated bound before the first answers arrive.
- A test on a fake clock with a slow origin shows the bound holding, and a fast origin still reaching full throughput.
- The change stays in the content-source seam's scheduler (CS-847's area), and the handbook's streaming text follows if it describes the startup.
