import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P4",
    title: "Point placement for labels and markers, and the widgets' occluders",
    today:
      "Eleven example files place DOM labels and markers by calling `toPixel` after each tick, and the design globe's exact snap reaches `projectToPixel`, which only `@cesium/core/internal` exports. The frames explorer hides labels under the widgets by matching their class names (`.cesium-time > *`, `.cesium-credits > *`, `.cesium-inspector > *`) in `labelPanels.ts`. That was recorded as a demotion; it is a missing export, so it is listed here.",
    move: "Add tracked points to the core (the worker façade plan's section 2.2: a point given once, its pixel position delivered each tick), and an `occluders()` on each `@cesium/ui` widget that covers the view. `projectToPixel` stays internal.",
    breaks:
      "Nothing breaks: additions. `examples/design-globe/exactSnap.ts` moves to tracked points, and `labelPanels.ts` drops its class names.",
    evidence: [
      { file: "examples/design-globe/exactSnap.ts", text: "projectToPixel" },
      {
        file: "examples/frames-explorer/labelPanels.ts",
        text: '".fx-hud, .fx-inset, .cesium-time > *, .cesium-credits > *, .cesium-inspector > *"',
      },
      {
        file: "packages/ui/src/credits.ts",
        text: 'root.className = "cesium-credits";',
      },
    ],
    surface: [
      {
        entry: "@cesium/core/internal",
        name: "projectToPixel",
        exported: true,
      },
      { entry: "@cesium/core", name: "projectToPixel", exported: false },
    ],
    users: {
      pattern: /\btoPixel\(|\bprojectToPixel\b/,
      files: [
        "examples/clipping/main.ts",
        "examples/clipping/overlay.ts",
        "examples/design-globe/cursor.ts",
        "examples/design-globe/exactSnap.ts",
        "examples/design-globe/main.ts",
        "examples/design-globe/measureLabels.ts",
        "examples/design-globe/measureTool.ts",
        "examples/transform-graph/markers.ts",
        "examples/vertical-exaggeration/main.ts",
        "examples/vertical-exaggeration/pins.ts",
        "examples/vertical-exaggeration/ruler.ts",
      ],
    },
  },
} satisfies MoveFragment;
