import type { MoveFragment } from "../types.ts";

export default {
  list: "LEFT_FOR_THE_REVIEW",
  move: {
    id: "R3",
    title: 'The main entry point\'s name, and "core" in the docs',
    today:
      'The umbrella package is `@cesium/next`, whose entry points are the keys of `exports` in its `package.json` (the main entry, and one for each of time, frames, crs, measure and ui, with more as plans add them); the rendering core is `@cesium/core`. The handbook calls the umbrella\'s main entry "core".',
    move: "Settled with the package map (CS-834), which the review covers with the API.",
    breaks: "A rename breaks every example's imports; mechanical.",
    evidence: [
      { file: "packages/cesium/package.json", text: '"name": "@cesium/next"' },
    ],
  },
} satisfies MoveFragment;
