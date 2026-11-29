import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D2",
    title: "`castTerrainRay` and five terrain tile types",
    today:
      "Partly done: CS-977 took `castTerrainRay`, `TerrainRayOptions` and `TerrainRayResult` out of the core's entry point, since the ray seam keeps the cast behind the query interface. `TerrainRayPatch`, `TerrainRayTarget` and `TerrainRayTile` stay public, because the globe, `Tileset3D` and `terrainQueries` name them, and the frames explorer's test hill builds a `TerrainRayTarget` of its own.",
    move: "Keep the three, marked experimental: they are how an app supplies a terrain the queries read. Nothing more to demote.",
    breaks: "Demoting them would break the frames explorer's test hill.",
    evidence: [
      { file: "packages/core/src/index.ts", text: "type TerrainRayTile," },
    ],
    surface: [
      { entry: "@cesium/core", name: "castTerrainRay", exported: false },
      { entry: "@cesium/core", name: "TerrainRayTile", exported: true },
      { entry: "@cesium/core", name: "TerrainRayTarget", exported: true },
      { entry: "@cesium/core", name: "TerrainRayPatch", exported: true },
    ],
    users: {
      pattern: /\bTerrainRay(Patch|Target|Tile)\b/,
      files: ["examples/frames-explorer/scenarios/testHill.ts"],
    },
  },
} satisfies MoveFragment;
