---
"@cesium/core": patch
---

Content sources and render feature pass registration now check every call at the trust boundary against a byte budget that counts strings, refuse calls after their source or feature has ended in the way each entry point's annotation states, and bound queued changes and buffered samples in bytes. A put, a want, a change-set op and a row name refuse a key over 32 768 code units.
