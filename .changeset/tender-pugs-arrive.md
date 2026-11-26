---
"@cesium/core": patch
---

Content workers now refuse tiles that state sizes, counts or node graphs past fixed limits, before allocating for them, and end a worker that stops responding for 30 seconds, failing its content instead of stalling loading. A glTF's images are decoded only when a texture uses them through a supported path, so an image kept for an unsupported optional extension (such as AVIF beside a PNG fallback) no longer costs a decode.
