import type { ExampleInfo } from "./types.ts";

export type {
  ExampleContext,
  ExampleInfo,
  ExampleModule,
  ExampleRun,
} from "./types.ts";

/** The gallery's examples, in the order it lists them. */
export const EXAMPLES: ExampleInfo[] = [
  {
    id: "realtime-tracks",
    title: "Real-time tracks",
    description:
      "Up to 10 million vehicles from a simulated feed, moved and clamped to terrain on the GPU and drawn by a vector style: trucks up close, symbols from afar.",
    labels: ["Live points", "Vector styling", "Terrain"],
    globe: "terrain",
    load: () => import("./realtime-tracks/main.ts"),
    source: () =>
      import("./realtime-tracks/main.ts?raw").then((m) => m.default),
  },
  {
    id: "translucency",
    title: "Translucency: moments and exact",
    description:
      "Moment-based OIT and exact sorted per-pixel lists one above the other on one camera, over glass from nearly clear to nearly opaque, stacked, crossing and boxed, with sliders and each way's cost.",
    labels: ["Translucency", "Rendering"],
    globe: false,
    layout: "side",
    stackNarrow: true,
    load: () => import("./translucency/main.ts"),
    source: () => import("./translucency/main.ts?raw").then((m) => m.default),
  },
  {
    id: "night-sky",
    title: "Night sky: the observer",
    description:
      "Stars, the Milky Way and the sun, seen by an eye or by a camera at an exposure: change who is looking and the light stays the same. Each control says whether it is physics, a model of an eye or a lens, or a look.",
    labels: ["Sky", "Exposure", "Glare"],
    globe: "ellipsoid",
    layout: "side",
    stackNarrow: true,
    noWarningNotice: false,
    load: () => import("./night-sky/main.ts"),
    source: () => import("./night-sky/main.ts?raw").then((m) => m.default),
  },
  {
    id: "slang-playground",
    title: "Slang playground",
    description:
      "Write custom shader stages in Slang and see them on a model as you type: compiled in the page by the Slang WebAssembly build.",
    labels: ["Custom shading", "Slang"],
    globe: false,
    layout: "side",
    stackNarrow: true,
    load: () => import("./slang-playground/main.ts"),
    source: () =>
      import("./slang-playground/main.ts?raw").then((m) => m.default),
  },
  {
    id: "brep-first-look",
    title: "B-reps: a first look",
    description:
      "Nine exact CAD shapes as B-reps; a second scene with booleans made live by two kernels in WebAssembly, SMLib and Open CASCADE, side by side in one render form; and a third that imports real parts from NIST's STEP test models with Open CASCADE. Draw the faces on the GPU, diced per view to an error in pixels, or tessellate them on the CPU. Switch display modes, color by surface kind, draw iso lines and normals, and pick a face for its exact point on the surface, or for which input of a boolean it came from.",
    labels: ["B-reps", "CAD"],
    globe: false,
    layout: "side",
    stackNarrow: true,
    // Its display-mode toolbar takes the view's top left.
    inspector: "bottom-left",
    load: () => import("./brep-first-look/main.ts"),
    source: () =>
      import("./brep-first-look/main.ts?raw").then((m) => m.default),
  },
  {
    id: "csg",
    title: "Solid modeling with CSG",
    description:
      "A small CAD tool: a toolbar, a feature tree and a properties panel over the view. Build a solid from primitives and booleans, evaluated live by Open CASCADE or SMLib in WebAssembly workers and drawn as B-reps on the GPU. Drag rows to reorder or reparent the procedure, drag a gizmo to move and turn a part, push or pull a face to change the parameter that made it, import a STEP file, undo anything.",
    labels: ["B-reps", "CAD", "CSG"],
    globe: false,
    // The workspace is laid over the whole view, so the panel stays empty.
    layout: "overlay",
    inspector: "bottom-left",
    panelTitle: "Solid modeling",
    load: () => import("./csg/main.ts"),
    source: () => import("./csg/main.ts?raw").then((m) => m.default),
  },
  {
    id: "mesh-editing",
    title: "Mesh editing: vertices, edges and faces",
    description:
      "A plain polygon mesh the page owns, edited directly beside the CSG sample's B-reps: hover, pick and drag a vertex, an edge or a face, in the plane facing you or along its normal, with undo. Each drag says what it cost the engine, measured per tick, and compares two ways of feeding it the edit: only the faces the drag touches, or the whole mesh.",
    labels: ["Editing", "Meshes", "Picking"],
    globe: false,
    layout: "side",
    panelTitle: "Mesh editing",
    stackNarrow: true,
    load: () => import("./mesh-editing/main.ts"),
    source: () => import("./mesh-editing/main.ts?raw").then((m) => m.default),
  },
  {
    id: "frames-explorer",
    title: "Frames and projections",
    description:
      "One frame tree, eleven real problems: each scenario builds its own tree, answers one question on the globe, and shows how sure it is and how that's checked.",
    labels: ["Frames", "Projections", "Measurement"],
    globe: "ellipsoid",
    layout: "side",
    // Its own "missing" item says when frame data didn't load.
    noWarningNotice: true,
    load: () => import("./frames-explorer/main.ts"),
    source: () =>
      import("./frames-explorer/main.ts?raw").then((m) => m.default),
  },
  {
    id: "design-globe",
    title: "Design coordinates on the globe",
    description:
      "A 50 km highway designed in California State Plane, placed rigidly at one anchor as most viewers do, then morphed into its reprojected placement, where every vertex is where the design means it; and sites in seven countries, each in its own CRS and height system.",
    labels: ["Engineering", "Projections", "3D Tiles"],
    globe: "terrain",
    layout: "side",
    panelTitle: "The story and its figures",
    stackNarrow: true,
    load: () => import("./design-globe/main.ts"),
    source: () => import("./design-globe/main.ts?raw").then((m) => m.default),
  },
  {
    id: "vertical-exaggeration",
    title: "Vertical exaggeration",
    description:
      "Everything drawn up to ten times as tall (globe, terrain, buildings, a model, pins) by one reference frame and a camera rig, with nothing set on any item. Picks and measurements go back through the map and report true heights.",
    labels: ["Terrain", "Frames", "Measurement"],
    globe: "terrain",
    params: [
      {
        name: "x",
        label: "exaggeration factor",
        type: "number",
        min: 1,
        max: 10,
      },
      {
        name: "view",
        label: "camera preset",
        type: "enum",
        values: ["valley", "zermatt-close"],
      },
    ],
    load: () => import("./vertical-exaggeration/main.ts"),
    source: () =>
      import("./vertical-exaggeration/main.ts?raw").then((m) => m.default),
  },
  {
    id: "clipping",
    title: "Clipping and sections",
    description:
      "A section plane and a clip box through an exact B-rep part, a closed mesh model and a mesh tileset at once: drag the handles in the view, union or intersect the planes, keep the inside or the outside, close the cut with instant GPU caps that follow a handle in the same frame (exact B-rep and mesh caps stay for picks and measurements), look square at it through a long lens, pick through it, and compare with a second view that doesn't use the clips.",
    labels: ["Clipping", "Sections", "B-reps", "3D Tiles"],
    globe: false,
    layout: "side",
    stackNarrow: true,
    load: () => import("./clipping/main.ts"),
    source: () => import("./clipping/main.ts?raw").then((m) => m.default),
  },
  {
    id: "clip-effects",
    title: "Clip effects: ghosts and shaders",
    description:
      "A clip box around buried pipes, with the ground inside it a hole, a translucent ghost (blended or stippled) or left whole, and a section plane whose effect a custom shader reads: hatching, fading and glowing by the distance from the cut. Pipes stay whole under a clip that removes what is over them.",
    labels: ["Clipping", "Terrain", "Translucency", "Custom shading"],
    globe: false,
    layout: "side",
    stackNarrow: true,
    load: () => import("./clip-effects/main.ts"),
    source: () => import("./clip-effects/main.ts?raw").then((m) => m.default),
  },
  {
    id: "transform-graph",
    title: "Transform graph",
    description:
      "Eight scenes on real data, each a small graph of affine, curvilinear and switch nodes with content and the camera placed at some of them: exaggerated Alps with the Moon left alone, a split view, a BIM site in UTM under the exaggeration, plan and profile, seismic time to depth, an exploded assembly, a lens on the camera, and subsidence over a city. The graph panel lights the route of each pick, and true values sit beside drawn ones.",
    labels: ["Frames", "Curvilinear maps", "Measurement", "Terrain"],
    globe: "terrain",
    layout: "side",
    panelTitle: "Scenes and their graphs",
    stackNarrow: true,
    load: () => import("./transform-graph/main.ts"),
    source: () =>
      import("./transform-graph/main.ts?raw").then((m) => m.default),
  },
];
