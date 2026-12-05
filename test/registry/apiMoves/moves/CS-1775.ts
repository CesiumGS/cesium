import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D-CS-1775",
    title: "`Engine.requestRender()`",
    today:
      "Removed (CS-1775). Every change that can show wakes the on-demand loop itself, except a change to an overlay: a view's drawing setters count up `View.revision`, a new public getter, when their value changes, and its fingerprint holds it; after changing an overlay or `view.overlays` outside a tick, the host calls `engine.wake()` and the next tick draws the view (the engine never modifies the overlay; `View.overlays` and `Overlay` are deprecated, to be removed by CS-1858 once apps draw lines and points as vector content in the overlay slot); a world marks the views its changes reach; and the engine fingerprints `sunDirection`, `icrfToFixed` and the Moon, which are set rather than written in place, and keeps named revisions for the rest of its own state (the sky, kernels, render features, readbacks, `whenReady`, the recorder). `Engine.wake()` stays for an application's work in its tick listeners and for overlays; it draws nothing by itself.",
    move: "Done: the name leaves the public API, and internal callers use the same dirty flags, not a private request.",
    breaks:
      "An application that called `engine.requestRender()` drops the call, or calls `engine.wake()` where its own tick listeners have work; one that wrote `sunDirection` or `icrfToFixed` in place sets it instead. `moonPosition` and `moonAxes` copy what they are given: writing the array given to them afterward no longer shows, so set them again. A camera's vectors written in place show after `version++`. An overlay or `view.overlays` changed outside a tick shows after `engine.wake()`; The engine never modifies the overlay. `View.overlays` and `Overlay` are deprecated, to be removed by CS-1858. No example, bench page or widget calls it.",
    evidence: [
      {
        file: "packages/core/src/scene/revisions.ts",
        text: "export const REVISION_NAMES = [",
      },
      {
        file: "packages/core/src/scene/Engine.ts",
        text: "set sunDirection(value: ArrayLike<number>) {",
      },
    ],
    surface: [{ entry: "@cesium/core", name: "Engine", exported: true }],
    users: { pattern: /\b(?:engine|deps)\??\.requestRender\(/, files: [] },
  },
} satisfies MoveFragment;
