---
id: CS-1774
title: "The Docs page's stale-figures note is clipped above the page and never clears: it becomes a clear notice that rebuilds when the measurement ends"
kind: work
state: done
created: 2026-12-04
project: CS-389
claimed_by: orch-11-CS-1774
touches: [bench/suite/views/Docs.tsx, bench/suite/docsFigures.ts, bench/suite/docsExport.mjs, bench/suite, test]
---

> **Source:** the owner, 2026-12-04: "that building figures panel that shows when loading the handbook seems to still be visible at the top of the page when it's done". What shows is the ready state's note (`state.note` in `bench/suite/views/Docs.tsx`), from `heavyWorkRefusal` in `bench/suite/docsExport.mjs`: the figures loaded from an earlier build, and a rebuild was skipped because a Dyno measurement was waiting for a quiet machine. It renders as a bare paragraph above the Docs page's layout, so it's clipped at the top, behind the rail's edge, and it stays after the measurement ends.

## Done when

- The note sits inside the Docs page's content column as a clear notice, not a bare line: it says the figures are from an earlier build, with that build's date, and why they weren't rebuilt.
- When the measurement ends, the page rebuilds the figures by itself and the notice goes, without a reload. While it waits, the notice says so. A "Rebuild now" control appears only when a build is allowed.
- Nothing is clipped at desktop width or at 380 px, in both themes, with the keyboard, and with reduced motion. The console stays clean.
- A test covers the three states: figures current (no notice), stale while a measurement waits (the notice), and the rebuild after it ends (the notice goes).
