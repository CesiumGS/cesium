import type { MemberFragment } from "../types.ts";

// Each class whose constructor is private for the engine alone (CS-269
// round 2, test/publishedConstructors.test.ts) is made by its static
// `make`, an engine internal stripped from the published declarations.
export default {
  ".": {
    CameraLayer: { "cannot-cross": `static.make` },
    ContentItem: { "cannot-cross": `static.make` },
    EditLayer: { "cannot-cross": `static.make` },
    GlobeTerrain: { "cannot-cross": `static.make` },
    ModelPlacement: { "cannot-cross": `static.make` },
    ModelResource: { "cannot-cross": `static.make` },
    SceneItem: { "cannot-cross": `static.make` },
    SourceContent: { "cannot-cross": `static.make` },
    SourceRuntime: { "cannot-cross": `static.make` },
  },
} satisfies MemberFragment;
