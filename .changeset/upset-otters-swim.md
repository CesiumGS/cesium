---
"@cesium/core": patch
"@cesium/frames": patch
"@cesium/ui": patch
---

The engine, a world and a view end what they hold with `dispose()` (`destroy()` stays as an alias): a world takes its tilesets with it, a view its links and waits, and a standing query ends with the view or world it names. Making anything in a disposed one throws. A view whose world ends now stays, without a world (`View.world` may be `undefined`), and draws only its background, and a viewer destroyed on a shared engine removes its views too; `Engine.viewBit` answers 0 for a view not in the engine.
