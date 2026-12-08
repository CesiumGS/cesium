---
id: CS-2010
title: harfrust's language-tag lookup becomes optional, upstream or as a pinned patch, so the runtime's module drops the 27 KB it never reaches
kind: work
state: proposed
created: 2026-12-07
project: CS-1648
---

> **Proposed.** Source: CS-2004's size report, relayed by orch-11 on 2026-12-07. Why now: the owner chose one module with every script (CS-1326 merges as one module), so the module's size is worth cutting where no feature is lost. This is the one cut CS-2004 found that drops nothing users see. Unblocks: 27 KB off the runtime module. Decider: owner. Filed 2026-12-07.

CS-2004 found that harfrust's language-tag lookup costs about 27 KB of the runtime's module, and that the text jobs never reach it. No feature flag turns it off.

## Done when

- The lookup is optional, either upstream in harfrust or as a patch carried at one exact pin with a security note in `cesium-runtime/reviews/`. Upstream is preferred.
- The module's size before and after is measured with CS-2004's harness, and the label job's output is unchanged.

## Not decided here

- Whether to carry a patched pin if upstream declines: the owner, with the measured saving.
