---
"@cesium/core": patch
---

The horizon occluder over the drawn terrain now always has a floor: the body's lowest stated terrain (11 km below Earth's ellipsoid, about 100 m below the Challenger Deep), drawn as the curvilinear map exaggerates it and less how far a drawn triangle dips below its vertices, so it culls the far side from the first tick with no tile loaded. Its walk over the loaded tiles runs in slices of the job system's apply phase, with a 1 ms floor while tiles stream, and only tightens the floor once the walk completes over tiles that held still under its cap; a tile loading there, a camera move, a map change or an unload drops it back to the floor. Until a walk settles, culling near the horizon is looser by the floor's depth, 11 km at 1× and 110 km under a ×10 exaggeration. Outside the engine's loop, a call still spends at most 1 ms on the walk.
