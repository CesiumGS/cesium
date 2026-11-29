import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D3",
    title: "Production modules exporting test-only helpers",
    today:
      "Done: the declaration build sets `stripInternal` (`scripts/build/declarations.mjs`, CS-612), so the three `@internal For tests` members of `LoadProjOptions` (`pins`, `importGlue`, `catalogPins`) are not in the published types. The module-level helpers made for tests (`sharedLoadCount`, `sharedManifestCount`, the de Boor evaluators) are in no entry point, public or internal.",
    move: "None left: nothing test-only is in the published surface. Moving the helpers out of their production modules is an internal tidy, not an API move.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "packages/crs/src/engineering/proj.ts",
        text: "@internal For tests: the SHA-256 each PROJ file must have",
      },
      { file: "scripts/build/declarations.mjs", text: "stripInternal: true," },
      {
        file: "packages/frames/src/sharedLoads.ts",
        text: "export function sharedLoadCount(): number {",
      },
      {
        file: "packages/core/src/brep/nurbs.ts",
        text: "export function evaluateNurbsSurface(",
      },
    ],
    surface: [
      { entry: "@cesium/crs", name: "LoadProjOptions", exported: true },
      { entry: "@cesium/frames", name: "sharedLoadCount", exported: false },
      {
        entry: "@cesium/frames/internal",
        name: "sharedLoadCount",
        exported: false,
      },
      {
        entry: "public:@cesium/core",
        name: "evaluateNurbsSurface",
        exported: false,
      },
    ],
    users: { pattern: /\b(importGlue|catalogPins)\b/, files: [] },
  },
} satisfies MoveFragment;
