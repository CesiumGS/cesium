---
"@cesium/core": patch
---

Content sources: every value a source hands the engine (pushes, batches, wants, settles, job specs, its capabilities) is now copied in once through one trust boundary. A getter, a symbol or a non-enumerable field is refused unread, a forged length is refused before anything is allocated, a sink copies a batch at put, and refusal messages carry no value from the source.
