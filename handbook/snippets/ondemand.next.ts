import type { Engine, View } from "cesium";
declare const engine: Engine;
declare const view: View;
// ---
// The default. Every change that can show wakes the loop.
view.observer.exposure = { ev100: 14 };
view.fxaa = false;

// Set, not written in place: the engine copies it and draws it.
engine.sunDirection = [0, 0, 1];
