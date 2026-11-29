import type { MoveFragment } from "../types.ts";

export default {
  list: "LEFT_FOR_THE_REVIEW",
  move: {
    id: "R4",
    title: "`Tileset3D.world`, `Tileset3D.addItem` and `Globe.load`",
    today:
      "`Tileset3D.world` and `Tileset3D.addItem(world, options)` name `World` in public signatures, which fits while `World` is public (R2). `Globe.load` is gone: the globe is made by `Globe.create`, marked `@internal`, through the engine's `addTerrain`.",
    move: "Keep `Tileset3D`'s two as they are while `World` stays public; nothing to do for `Globe`.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "packages/core/src/streaming/Tileset3D.ts",
        text: "get world(): World {",
      },
      {
        file: "packages/core/src/streaming/Tileset3D.ts",
        text: "addItem(world: World, options: SceneItemOptions): SceneItem {",
      },
      {
        file: "packages/core/src/globe/Globe.ts",
        text: "/** @internal Streams a terrain source as a globe (`Engine`). */",
      },
    ],
    surface: [{ entry: "@cesium/core", name: "Tileset3D", exported: true }],
  },
} satisfies MoveFragment;
