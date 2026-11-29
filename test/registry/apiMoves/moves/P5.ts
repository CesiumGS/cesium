import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P5",
    title: "Camera rigs and orbit controls",
    today:
      "Public: `Rig`, `defaultRig`, `OrbitController` and `orbitPose` from the core, `rigPreset` from frames, `planOrbit` from ui. The frames explorer still builds about 700 lines on top (`orbit.ts`, `cameraRig.ts`): a flight that hands the camera back to the globe controls or an orbit when it lands or the user takes over (`CameraFlow`), an orbit carried with a moving subject as the clock runs (`followRig`), and range limits widened by an interrupt (`rangeLimits`, `landedLimits`).",
    move: "Move the hand-over, the follow and the range limits into `@cesium/ui`'s controllers as experimental options (for example `OrbitController`'s `follow` and a flight's `onLand`), built on `CameraLayer.setRig`.",
    breaks:
      "Nothing breaks: additions. The frames explorer's `orbit.ts` and `cameraRig.ts` shrink to its own views.",
    evidence: [
      {
        file: "examples/frames-explorer/orbit.ts",
        text: "export class CameraFlow<R> {",
      },
      {
        file: "examples/frames-explorer/orbit.ts",
        text: "export function followRig(",
      },
      {
        file: "examples/frames-explorer/orbit.ts",
        text: "export function rangeLimits(",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "OrbitController", exported: true },
      { entry: "@cesium/frames", name: "rigPreset", exported: true },
      { entry: "@cesium/ui", name: "planOrbit", exported: true },
    ],
  },
} satisfies MoveFragment;
