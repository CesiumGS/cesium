import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P8",
    title:
      "Three small reaches: a compound CRS's parts, the Slang module, an exposure's text",
    today:
      "The design globe reaches `compoundParts` (a compound CRS's horizontal and vertical parts) in the CRS package. The Slang playground reaches the engine's Slang module (`cesiumModule` and `shaders/cesium.slang?raw`) for its language server. The Slang playground and the bench's Viewer reach `ev100Text` in the observer panel's module to print an exposure.",
    move: "Export `compoundParts` from `@cesium/crs`; export the Slang module's source as part of the shader contract (the principle that Slang is first-class); export `ev100Text` from `@cesium/ui`.",
    breaks: "Nothing breaks: additions.",
    evidence: [
      {
        file: "packages/crs/src/engineering/crs.ts",
        text: "export function compoundParts(",
      },
      { file: "packages/core/src/scene/slangStages.ts", text: "cesiumModule" },
      {
        file: "packages/ui/src/observerPanel.ts",
        text: "export function ev100Text(",
      },
    ],
    surface: [
      { entry: "@cesium/crs", name: "compoundParts", exported: false },
      { entry: "@cesium/ui", name: "ev100Text", exported: false },
    ],
  },
} satisfies MoveFragment;
