---
"@cesium/core": minor
---

After a lost GPU device, the engine now draws again on the replacement device. Views of a world made before the loss aren't drawn or picked: `Engine.errors` names each such world; make its content again in a new world, set the views' `world` to it, and remove the old one (`removeWorld`). Post stages that were on stay off until their `enabled` is set to true, and so will custom shaders and styles that ran with unbounded loops once the loop check can be lifted (CS-58). `CustomShader.enabled` and `FeatureStyle.enabled` are new, and `Engine.suspended` lists what a loss turned off and why. The new, experimental `Engine.onContextRestored(listener)` calls the listener once the replacement device's render context is made, with `Engine.suspended` as its argument, so you know when to make your worlds again; it isn't called if recovery stops after a second loss within 60 seconds.
