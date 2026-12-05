---
id: CS-1861
title: "CS-1487's four view questions: viewId, a removed view's viewBit, maxViews above 32, and view-number reuse"
kind: decision
state: done
created: 2026-12-05
project: CS-437
decider: owner
answer: "Add Engine.viewId(view); a removed view's viewBit() throws; Engine.create throws for maxViews above 32, with a design for more views (CS-1862); view numbers are reused for now"
answered_at: 2026-12-05T08:17:24Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1487 (doc gaps a host found) raised four API questions about views, relayed by orch-11 on 2026-12-05.

1. Should Engine get `viewId(view)`, a view's stable number? (Recommended: add.)
2. `viewBit()` of a removed view answers 1 today, a bit that may belong to another view. (Recommended: throw.)
3. `maxViews` above 32 isn't refused, though the view mask is 32 bits. (Recommended: throw at create.)
4. A removed view's number can be reused. (Recommended: leave.)

## Answer (the owner, 2026-12-05)

1. "Add it (Recommended)". It goes through the API review.
2. "Throw (Recommended)".
3. Asked first: "is there a reason we only support 32 views? performance? why not support as many views as the memory budget would allow?" Told the limit is the draw record's 32-bit viewMask (one uint per draw, tested by the cull kernel), and that per-view draw lists could scale with memory, the owner chose "Throw at 32 now; design more (Recommended)": `Engine.create` refuses `maxViews` above 32, and CS-1862 designs more views.
4. "Reuse for now (Recommended)": numbers are reused as documented, guarded by CS-1399's clearing and the throw in answer 2; revisited in CS-1862.
