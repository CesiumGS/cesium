import type { MoveFragment } from "../types.ts";

export default {
  list: "LEFT_FOR_THE_REVIEW",
  move: {
    id: "R1",
    title:
      "The transform graph's `Warp`, `Route`, `resolveRoute` and `NonRigidRouteError`",
    today:
      "CS-712 renamed two: `Warp` became the curvilinear maps (`CurvilinearMap`, public), and `NonRigidRouteError` became `NonAffineRouteError` (in `@cesium/core/internal`, for frames). Two different `Route`s remain: the camera layer's public `Route` interface (the steps to the render root) and the transform graph's unexported `Route` class (`routeBetween`). `resolveRoute` is in no entry point.",
    move: "Give the transform graph's class its own name before it is exported (for example `NodeRoute`), so `Route` means one thing. Keep `resolveRoute` and `NonAffineRouteError` internal until an app needs them.",
    breaks: "Nothing: neither is used by an example, the bench or a widget.",
    evidence: [
      {
        file: "packages/core/src/camera/route.ts",
        text: "export interface Route {",
      },
      {
        file: "packages/core/src/transform/route.ts",
        text: "export class Route {",
      },
      {
        file: "packages/core/src/camera/route.ts",
        text: "export function resolveRoute(",
      },
      {
        file: "packages/core/src/camera/route.ts",
        text: "export class NonAffineRouteError extends Error {",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "Route", exported: true },
      { entry: "@cesium/core", name: "Warp", exported: false },
      { entry: "@cesium/core", name: "resolveRoute", exported: false },
      {
        entry: "@cesium/core/internal",
        name: "NonAffineRouteError",
        exported: true,
      },
    ],
    users: {
      pattern: /\b(resolveRoute|NonAffineRouteError|routeBetween)\b/,
      files: [],
    },
  },
} satisfies MoveFragment;
