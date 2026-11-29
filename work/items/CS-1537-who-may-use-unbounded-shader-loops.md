---
id: CS-1537
title: Who may use unbounded shader loops (allowUnboundedLoops)?
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: D
answered_at: 2026-11-29T16:26:19.922Z
answered_via: question-tool
answered_by: owner
---

## Question

`allowUnboundedLoops` opts out of the rule that every shader loop has a constant bound. Who may use it?

Raised by CS-1459's restructure design (`report-CS-1459.md`), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Post stages only, named in the refusal; no opt-out for custom shaders or styles.
- B. Remove it.
- C. Universal: one setting for any shader code, content-supplied code included.
- D. By trust: `EngineOptions.allowUnboundedLoops` covers the host's own code; a per-source `trusted` flag extends it to content the host controls; untrusted content never gets it; and the engine recovers from a lost device.

Recommended: A, then D.

## Answer

Recorded in the front matter. The owner chose "By trust (Recommended)".

The owner first asked: "any reason to not make allowUnboundedLoops a universal setting across the engine? if people have a good reason for it, we should let them do it, if it crashes their local gpu, that's on them and expected behavior", then "tell me more about why content supplied code is any different here". The chief of staff explained that content-supplied code can come from anyone through data, so a dataset could hang end users' GPUs or get a site's GPU access blocked by the browser, and that the real line is trust. The owner then chose D.
