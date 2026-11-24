/**
 * What the Rendering tab says about the pipeline that code can't say itself:
 * what each pass does, where the seams are, and why choices were made. Which
 * passes exist, what they read and write, and each target's format are
 * generated (scripts/handbookData.mjs `readPipeline`). The build warns when a
 * pass has no note here, or a note names a pass, test or code name that no
 * longer exists.
 *
 * Plain data, with no imports: the data script reads this file too.
 */

export type PassKind = "compute" | "render" | "copy" | "compute, render";

export interface PassNote {
  group: string;
  kind: PassKind;
  /** What it's for, in a line. */
  summary: string;
  /** More, for its entry below the chart. */
  detail: string;
  /** When it does nothing. */
  skipped?: string;
  /** Buffers and persistent textures the graph doesn't track. */
  reads?: readonly string[];
  writes?: readonly string[];
}

/** Buffers and persistent textures, as columns of the chart (by hand). */
export const BUFFERS = [
  "view block",
  "draw records",
  "transforms",
  "clip regions",
  "items",
  "draw arguments",
  "lights and froxels",
  "shadow map",
  "AO buffer",
] as const;

export const PASS_GROUPS = [
  "Set up the view",
  "Depth and occlusion",
  "The opaque scene",
  "Translucency",
  "Read back",
  "To the screen",
] as const;

export const PASSES: Record<string, PassNote> = {
  shadows: {
    group: "Set up the view",
    kind: "compute, render",
    summary: "Each cascade: its own cull, then the casters' depth.",
    detail:
      "For each of the 4 cascades, the cascade's view block is copied in, the world is culled again for it, without point sets, and the casters' bundle draws depth into that layer of the shadow map. A draw under a route links the route's position-only module, with no Jacobian, so its shadow falls where it is drawn. A clip cuts a caster out, and a clip's ghost casts none. The Shadows tab follows this through.",
    skipped: "When the view has no shadows this tick.",
    reads: ["view block", "draw records", "transforms", "clip regions"],
    writes: ["items", "draw arguments", "shadow map"],
  },
  "height-captures": {
    group: "Set up the view",
    kind: "compute, render",
    summary: "Ground only, straight down, for heights.",
    detail:
      "A capture this view owes draws the ground into its own depth texture from above, after a cull of its own. Reverse-Z clears to 0, which means nothing below the capture's bottom.",
    skipped: "When no capture is due from this view.",
    reads: ["view block", "draw records", "transforms", "clip regions"],
    writes: ["items", "draw arguments"],
  },
  "select-view": {
    group: "Set up the view",
    kind: "copy",
    summary: "This view's blocks, copied into the current buffers.",
    detail:
      "The view, shadow and light blocks go from staging into one global buffer each. Render bundles are recorded once, so they never need a per-view binding: the buffers they read are rewritten per view instead.",
    writes: ["view block", "lights and froxels"],
  },
  lights: {
    group: "Set up the view",
    kind: "compute",
    summary: "Point and spot lights into froxels.",
    detail:
      "One workgroup per tile of a 32 × 18 × 32 froxel grid assigns the view's lights, for the opaque pass to read.",
    skipped: "When the view has no point or spot lights.",
    reads: ["view block"],
    writes: ["lights and froxels"],
  },
  cull: {
    group: "Set up the view",
    kind: "compute",
    summary: "Which draws this view sees, and their draw arguments.",
    detail:
      "The first view's cull uploads changed table rows. Then the batches' counts clear, cullRecords and cullInstances append visible items, and writeDrawArgs writes the indirect arguments. Point sets follow, with cullPoints and writePointArgs. A b-rep's patch draws are then diced for this view, in a compute pass of their own that the graph doesn't list: dicePatches sizes each span's grid and writePatchArgs writes the indirect arguments. The Tessellation tab follows it. This is also the one place large coordinates meet the camera.",
    reads: ["view block", "draw records", "transforms"],
    writes: ["items", "draw arguments"],
  },
  "sky-view": {
    group: "Set up the view",
    kind: "render",
    summary: "The sky around the camera, as a table.",
    detail: "Built before the opaque pass draws from it.",
    skipped: "When the view draws no sky, or the camera is outside the air.",
    reads: ["view block"],
  },
  environment: {
    group: "Set up the view",
    kind: "compute, render",
    summary: "Environment lighting, rebuilt from the sky if due.",
    detail: "The view's probe is rebuilt only when it's pending.",
    skipped: "When the probe isn't due.",
    reads: ["view block"],
  },
  "aerial-perspective": {
    group: "Set up the view",
    kind: "compute, render",
    summary: "The air between the camera and the scene.",
    detail:
      "A volume for the opaque pass to read. From high up, it's marched per vertex instead, with no volume.",
    skipped: "When the view draws none, or marches per vertex.",
    reads: ["view block"],
  },
  prepass: {
    group: "Depth and occlusion",
    kind: "render",
    summary: "Single-sampled depth and normals, for ambient occlusion.",
    detail:
      "Draws what the view culled, with the casters' vertex stage and the opaque pass's discards, clips included. A draw under a route uses the position-only route module here, as in the shadow and pick passes. Its targets are what screen-space passes read.",
    skipped: "When ambient occlusion is off for the view.",
    reads: [
      "view block",
      "draw records",
      "clip regions",
      "items",
      "draw arguments",
    ],
  },
  "occlusion-cull": {
    group: "Depth and occlusion",
    kind: "compute, render",
    summary:
      "Two phases: what last tick's depth hides is tested again against this tick's.",
    detail:
      "The cull tests what the frustum keeps against the depth pyramid the view's last tick left. What it hides goes to a retest list, the rest to their batches (phase 1). Phase 1's depth builds this tick's pyramid, from one sample a pixel, and the retest draws the listed items that the new pyramid shows (phase 2). So nothing pops in, and a wrong first verdict, after a camera jump, costs time and never the image. With ambient occlusion on, the pass rides inside the depth prepass, which splits in two. Without it, the pass draws phase 1's depth itself. Only opaque triangles in the engine's own pipelines are tested: no blended material, line, point, patch, billboard or custom shader. Views with clips, direct submission, or no depth prepass in the engine don't cull this way. `View.occlusionCulling` switches it, \"on\" by default. The inspector counts the draws and triangles it hides.",
    skipped:
      "When the view's switch is off, or it has clips or direct submission.",
    reads: ["draw records", "items"],
    writes: ["items", "draw arguments"],
  },
  occlusion: {
    group: "Depth and occlusion",
    kind: "compute",
    summary:
      "The tile boxes selection asked about, tested against the pyramid.",
    detail:
      "The view's drawn depth, as a pyramid, answers the boxes tile selection queried. The verdicts come a tick or two late, so selection uses them only where nothing drawn is removed: holding back refinement, ordering requests, and coarsening a tile that has been hidden for 2 s. With the draw cull on, this reads the pyramid that pass built, instead of building its own. An analytic occluder, such as the horizon occluder of a curvilinear globe, answers on the CPU with no delay and can be drawn into the pyramid first.",
    skipped: "When the view has no tile boxes to ask about.",
    reads: ["view block"],
  },
  "ambient-occlusion": {
    group: "Depth and occlusion",
    kind: "compute",
    summary: "A horizon search at half resolution, then a blur.",
    detail:
      "The trace runs at half resolution. The blur upsamples to full resolution and packs the result into a buffer the opaque pass reads, one global buffer rewritten per view, like the shadow map.",
    skipped: "When ambient occlusion is off for the view.",
    reads: ["view block"],
    writes: ["AO buffer"],
  },
  stars: {
    group: "The opaque scene",
    kind: "render",
    summary: "The stars, into a layer the sky draws from.",
    detail:
      "Strips of a few pixels a star, from the sky cells the cull found on screen, into a layer of its own that the sky's draw reads in the opaque pass. A star's light is kept whatever its spread.",
  },
  "section-caps": {
    group: "The opaque scene",
    kind: "render",
    summary: "Parity of each section's cap faces, two bits to a face.",
    detail:
      "For a view with `View.clipCaps` and clips that make a face, the solids' surfaces beyond each cap face are counted into two single-sampled targets, a bit a face, by a blend that toggles. The opaque pass then draws the cap with one triangle over the view, after the content, where the count is odd: a solid cut by a plane shows its inside as a face, on the GPU, for any solid and any clip.",
    skipped: "When the view has no caps, or no clip that makes a face.",
  },
  opaque: {
    group: "The opaque scene",
    kind: "render",
    summary: "Depth first, then shading where that depth is, at 4 × MSAA.",
    detail:
      "The world's depth bundle draws first with no color, then its shading bundle shades where depth is equal, so each sample shades once. A draw under a transform-graph route is a pipeline variant of its own, linked like a custom shader, with the route's center constants in its placements row; the depth bundle uses the position-only module. Clips cut here and hand a custom shader their distance, flags, id and parameters. Point symbols the cull rasterized draw next, then the section caps, then the sky. Lit color goes to rgba16float, unlit color to a separate display-referred target, and feature IDs to rg16uint.",
    reads: [
      "view block",
      "draw records",
      "clip regions",
      "items",
      "draw arguments",
      "lights and froxels",
      "shadow map",
      "AO buffer",
    ],
  },
  translucent: {
    group: "Translucency",
    kind: "compute, render",
    summary: "Per-pixel lists, or moments, chosen per view.",
    detail:
      'A scene item below opacity 1 draws only here, so it writes no depth, casts no shadow and takes no ambient occlusion. In "exact" mode, blended fragments go into per-pixel lists, and a compute pass sorts and blends each list. In "moments" mode, one pass writes their moments and a second their weighted light. Translucent terrain is drawn here like any other blended surface, with no pass of its own. So are a b-rep\'s patch draws with a blended material, in both methods, with their per-pixel trims, reading the view\'s diced chunks; and the ghosts of a clip\'s translucent effect, which are cut out of the opaque passes and blended here.',
    reads: [
      "view block",
      "draw records",
      "clip regions",
      "items",
      "draw arguments",
    ],
  },
  composite: {
    group: "Translucency",
    kind: "render",
    summary: "Translucency over the opaque pass's resolved targets.",
    detail:
      "A full-screen pass. Only the meter reads those targets before it does.",
  },
  meter: {
    group: "Translucency",
    kind: "compute",
    summary: "A reading of the image, for automatic exposure.",
    detail:
      "It takes the scene's light alone: the surface writes light's share of each pixel to the target's alpha, so emission, added after exposure, doesn't pull the reading. It runs before the composite and puts the translucent layers' light, emission left out, over what the opaque pass drew. Read back later, and a reading that moves the state asks for a tick.",
    skipped: "When the view's exposure is fixed.",
  },
  "depth-range": {
    group: "Read back",
    kind: "compute",
    summary: "The nearest and farthest surface shown.",
    detail: "Read back a tick or so late, for the next tick's shadow cascades.",
  },
  "hdr-readback": {
    group: "Read back",
    kind: "copy",
    summary: "The image's HDR values, when something asks.",
    detail: "Copies what was asked for into a readback buffer.",
    skipped: "When no read is pending.",
  },
  "hdr-readback.glare": {
    group: "Read back",
    kind: "copy",
    summary: "The image's HDR values after glare, when something asks.",
    detail: "The same read as the one before glare, from the image glare left.",
    skipped: "When no read is pending.",
  },
  pick: {
    group: "Read back",
    kind: "compute",
    summary: "Feature ID and depth at one pixel.",
    detail:
      "Reads sample 0, because integer targets can't be MSAA-resolved. One pick per tick keeps the shared buffers simple. A view that isn't rendering serves a pick from its last image with this pass alone.",
    skipped: "When no pick is pending.",
  },
  adaptation: {
    group: "To the screen",
    kind: "compute",
    summary: "The eye's local adaptation, as a bilateral grid.",
    detail:
      "The image's log luminance at a sixteenth of its size by 16 levels, blurred, for the present pass. With glare on it reads glare's image, so the veil is in what the eye adapts to; the meter still reads before glare.",
    skipped: "When the view's exposure isn't the \"eye\" kind.",
  },
  "post.perView": {
    group: "To the screen",
    kind: "compute",
    summary: "A stage's values for this view, after the adaptation.",
    detail:
      "Runs each rendered tick, only if a stage has a per-view function. It can leave a stage out of this view, and sets the view's own copy of its uniforms.",
    skipped: "Unless a stage has a per-view function.",
  },
  "present.response": {
    group: "To the screen",
    kind: "render",
    summary: "Scene light to exposed light, for the stages between them.",
    detail:
      "The first half of the present pass's shader, the camera's exposure or the eye's model, into a target of its own. Post stages in the `exposed` slot read it.",
    skipped: "Unless an `exposed` post stage is on.",
  },
  present: {
    group: "To the screen",
    kind: "render",
    summary: "Tone mapping to the target, with optional FXAA.",
    detail:
      "Combines lit and unlit color, tone maps and encodes. With FXAA or a `display` post stage on, it tone maps into the ldr target first. With an `exposed` post stage on, only the second half of its shader runs.",
  },
  "present.final": {
    group: "To the screen",
    kind: "render",
    summary: "What `display` post stages left, into the view's rectangle.",
    detail:
      "FXAA reads their image here if it's on. Otherwise a plain copy does. Overlays draw on top.",
    skipped: "Unless a `display` post stage is on.",
  },
};

/** What an imported target's format is: the graph doesn't declare these. */
export const IMPORTED_FORMATS: Record<string, string> = {
  "featureId.msaa": "rg16uint",
  "depth.msaa": "depth32float",
  output: "the canvas's",
};

/** Formats chosen in code by what the device offers. */
export const EXPRESSION_FORMATS: Record<string, string> = {
  "moments.zero": "chosen by device",
  "moments.higher": "chosen by device",
};

export interface SeamNote {
  id: string;
  name: string;
  /**
   * Code names, each checked to exist in its file: a path in the core
   * (packages/core), or from the repository root when it starts with
   * `packages/`.
   */
  code: readonly { name: string; file: string }[];
  /** Passes it's drawn on in the chart. */
  passes: readonly string[];
  today: string;
  readyFor: string;
  guards: readonly { file: string; title: string }[];
}

export const SEAMS: readonly SeamNote[] = [
  {
    id: "S1",
    name: "Per-draw constants",
    code: [
      {
        name: "DrawConstants",
        file: "packages/core/src/render/drawConstants.ts",
      },
      {
        name: "drawRecord",
        file: "packages/core/src/shaders/cullTables.slang",
      },
    ],
    passes: ["shadows", "cull", "prepass", "opaque", "translucent"],
    today: "A 160-byte record per draw in a table mirrored to the GPU.",
    readyFor: "Immediates or push constants",
    guards: [
      {
        file: "test/seams.test.ts",
        title: "writes draw records only in src/render/drawConstants.ts",
      },
      {
        file: "test/seams.test.ts",
        title: "reads draw records in Slang only through drawRecord",
      },
      {
        file: "test/seams.test.ts",
        title: "writes the records' GPU table only through the seam",
      },
    ],
  },
  {
    id: "S2",
    name: "Draw arguments",
    code: [
      {
        name: "DrawArguments",
        file: "packages/core/src/render/drawArguments.ts",
      },
      {
        name: "argumentSlot",
        file: "packages/core/src/shaders/cullTables.slang",
      },
    ],
    passes: ["shadows", "cull", "prepass", "opaque", "translucent"],
    today: "One indirect draw per batch, its items bound as a vertex buffer.",
    readyFor:
      "Multi-draw indirect or GPU-driven submission. The patch dice already writes its own counts, with writePatchArgs",
    guards: [
      {
        file: "test/seams.test.ts",
        title:
          "issues indexed and indirect draws only in src/render/drawArguments.ts",
      },
      {
        file: "test/seams.test.ts",
        title:
          "reaches draw arguments in Slang only through cullTables' accessors",
      },
    ],
  },
  {
    id: "S3",
    name: "Geometry submission",
    code: [
      { name: "drawBatch", file: "packages/core/src/render/drawArguments.ts" },
    ],
    passes: ["prepass", "opaque", "translucent"],
    today: "Vertex and index buffers bound on one path only.",
    readyFor: "A mesh-shader backend replacing the compute-plus-indirect stage",
    guards: [
      {
        file: "test/seams.test.ts",
        title: "binds vertex and index buffers only on the submission path",
      },
    ],
  },
  {
    id: "S4",
    name: "Per-vertex placements",
    code: [
      {
        name: "placementRow",
        file: "packages/core/src/shaders/placement.slang",
      },
      { name: "placements", file: "packages/core/src/scene/placementTable.ts" },
      { name: "placementOf", file: "packages/frames/src/placementQuery.ts" },
    ],
    passes: ["shadows", "prepass", "opaque", "translucent"],
    today: "A placements buffer, evaluated in the vertex stage.",
    readyFor: "Another per-draw data backend",
    guards: [
      {
        file: "test/seams.test.ts",
        title: "is read in Slang only through placement.slang's placementRow",
      },
      {
        file: "test/seams.test.ts",
        title: "is written only by src/scene/placementTable.ts",
      },
    ],
  },
  {
    id: "S5",
    name: "Bindless resources",
    code: [
      {
        name: "materialTexture",
        file: "packages/core/src/shaders/surface.slang",
      },
    ],
    passes: ["opaque", "translucent"],
    today: "A per-material bind group, baked into the bundle.",
    readyFor: "WebGPU resource tables",
    guards: [
      {
        file: "test/bindless.test.ts",
        title: "reads material textures only through materialTexture",
      },
    ],
  },
  {
    id: "S6",
    name: "Ray queries",
    code: [
      { name: "queries", file: "packages/core/src/scene/Engine.ts" },
      { name: "QueryHost", file: "packages/core/src/query/queries.ts" },
    ],
    passes: [],
    today:
      "Beside the frame graph: CPU structures for drawn terrain, and a brute-force GPU cast for draws. Asynchronous, batched, with three-way answers.",
    readyFor: "A hardware ray-query engine",
    guards: [
      {
        file: "test/seams.test.ts",
        title:
          "examples and measure reach rays only through the query interface",
      },
      {
        file: "test/seams.test.ts",
        title: "the query interface's backends are where rays are reached",
      },
    ],
  },
  {
    id: "S7",
    name: "The linker's named boundaries",
    code: [
      {
        name: "SURFACE_BOUNDARY",
        file: "packages/core/src/shaders/link/boundary.ts",
      },
      {
        name: "SURFACE_VERTEX_BOUNDARY",
        file: "packages/core/src/shaders/link/boundary.ts",
      },
      {
        name: "POINT_STYLE_BOUNDARY",
        file: "packages/core/src/shaders/link/boundary.ts",
      },
      {
        name: "POOL_STYLE_BOUNDARY",
        file: "packages/core/src/shaders/link/boundary.ts",
      },
    ],
    passes: ["cull", "prepass", "opaque", "translucent"],
    today:
      "User shaders and styles join engine shaders through a declared boundary. A mismatch is a diagnostic naming the unit and line.",
    readyFor: "Slang module linking, WESL-style imports, or WGSL linking",
    guards: [
      { file: "test/linker.test.ts", title: "is what surface.slang exports" },
      {
        file: "test/linker.test.ts",
        title: "is met by a custom shader's units, named values included",
      },
    ],
  },
  {
    id: "S8",
    name: "Module boundaries a host can replace",
    code: [
      {
        name: "FrameResolver",
        file: "packages/core/src/camera/frameResolver.ts",
      },
      { name: "CoordinateService", file: "packages/frames/src/index.ts" },
      { name: "SnapService", file: "packages/crs/src/index.ts" },
    ],
    passes: [],
    today:
      "Frame resolver, coordinate service, snap service, selection policy and controllers are interfaces. The core imports none of the modules behind them.",
    readyFor: "A host application's own services",
    guards: [
      {
        file: "test/importBoundary.test.ts",
        title: "the packages follow the rule their package.json files state",
      },
    ],
  },
  {
    id: "S9",
    name: "Acceleration-structure lifetime",
    code: [
      { name: "acceleration", file: "packages/core/src/scene/World.ts" },
      {
        name: "AccelerationStructures",
        file: "packages/core/src/streaming/acceleration.ts",
      },
    ],
    passes: [],
    today:
      "A hook told of every tile placed and unloaded, with nothing behind it yet.",
    readyFor: "Per-tile and per-tick acceleration structures for ray queries",
    guards: [
      {
        file: "test/acceleration.test.ts",
        title:
          "sees every tile placed and unloaded, with its draws, on a streamed tileset",
      },
    ],
  },
];

export interface DecisionNote {
  id: string;
  title: string;
  chosen: string;
  /** What it was instead of; left out where the sources don't say. */
  insteadOf?: string;
  /** Why; left out where the sources don't say. */
  why?: string;
  source: string;
  passes: readonly string[];
}

export const DECISIONS: readonly DecisionNote[] = [
  {
    id: "D1",
    title: "GPU-driven culling, with one indirect draw per batch",
    chosen:
      "A compute cull per view appends visible items, and each batch of records sharing a mesh and material is one indirect draw.",
    insteadOf: "A command list rebuilt on the CPU each tick, as in 1.x.",
    why: "An indirect call's cost scales with the number of calls: at 20,000 draws, on an Intel iGPU, GPU time in the pass was 8.67 ms against 4.37 ms for direct draws. So calls are batched rather than one per draw.",
    source: "Overall plan, sections 3.3 and 10",
    passes: ["cull"],
  },
  {
    id: "D2",
    title: "Render bundles, recorded once",
    chosen:
      "A world's draws are recorded into bundles, re-recorded only when its batches change. Per-view data lives in buffers rewritten per view.",
    why: "CPU time per tick stayed flat, at 0.6 to 0.9 ms, from 1,000 to 20,000 draws.",
    source: "The history note docs/history/m0-spike-results.md",
    passes: ["select-view", "opaque"],
  },
  {
    id: "D3",
    title: "Depth first inside the MSAA opaque pass",
    chosen:
      "The opaque pass draws its depth, then shades only where depth is equal. Positions are @invariant, so both stages agree to the bit.",
    insteadOf: "Shading every fragment that passes the depth test as drawn.",
    why: "With lights, cost was per fragment drawn, not per pixel. Over lower Manhattan by night, the opaque pass took 6.9 ms against 10.0 with 576 spots, and 4.3 against 6.4 without lights.",
    source: "The design note docs/design/lighting-and-shading.md, r44",
    passes: ["opaque"],
  },
  {
    id: "D4",
    title: "A depth and normal prepass for screen-space work",
    chosen:
      "A separate, single-sampled prepass drawn from the same culled batches.",
    insteadOf: "A visibility buffer.",
    why: "Ambient occlusion needs depth and normals before shading. A visibility buffer's deferred shading waits on bindless textures, and writing triangle IDs needs primitive_index, an optional feature. A visibility buffer can replace the prepass later without changing what reads its targets.",
    source: "The design note docs/design/lighting-and-shading.md",
    passes: ["prepass", "ambient-occlusion"],
  },
  {
    id: "D5",
    title: "On-demand rendering by default",
    chosen:
      "The engine tracks what changed, per view, and renders only what can show it. Continuous rendering is an option.",
    insteadOf: "Rendering every tick, 1.x's default.",
    why: "Every scene change already goes through engine APIs, so the engine can see them. 1.x can't see every change, so its on-demand mode is opt-in.",
    source: "The design note docs/design/rendering-on-demand.md",
    passes: [],
  },
  {
    id: "D6",
    title: "A 160-byte record and a separate transform table",
    chosen:
      "A draw record holds a transform index. Transforms live in their own table, composed in float64 on the CPU.",
    insteadOf: "A flattened placement in every record (192 bytes then).",
    why: "With placements flattened into records, moving anything meant rewriting every one of its records. The record is 148 bytes used, padded to WGSL's 16-byte alignment.",
    source:
      "The design note docs/design/transforms-and-instancing.md; packages/core/src/render/layout.ts",
    passes: ["cull"],
  },
  {
    id: "D7",
    title: "HDR for lit color, a display target for unlit",
    chosen:
      "Lit color in rgba16float, tone mapped at the end. Unlit color in rgba8unorm-srgb, never tone mapped.",
    why: "It matches the parity baseline: 1.x with HDR on for lit color, and off for unlit.",
    source: "The decision record docs/decisions/r4-owner-decisions.md",
    passes: ["opaque", "present"],
  },
  {
    id: "D8",
    title: "Feature IDs in rg16uint, read at sample 0",
    chosen:
      "A 32-bit ID split across two channels, read with a custom sample-0 resolve at pick time.",
    insteadOf: "r32uint.",
    why: "WebGPU doesn't allow multisampled r32uint, and integer targets can't be MSAA-resolved.",
    source: "Overall plan, sections 3.5 and 10",
    passes: ["opaque", "pick"],
  },
  {
    id: "D9",
    title: "Asynchronous picks",
    chosen: "A pick reads targets already drawn and answers through a promise.",
    insteadOf:
      "1.x's synchronous pick, which re-renders into a pick framebuffer.",
    why: "mapAsync takes a tick or more, so the API exposes that as a promise.",
    source: "Overall plan, sections 2 and 3.5",
    passes: ["pick"],
  },
  {
    id: "D10",
    title: "Two translucency modes, chosen per view",
    chosen:
      'Translucent fragments are composited in a dedicated pass, as exact per-pixel lists ("exact") or by moments ("moments").',
    source: "The design note docs/design/architecture.md",
    passes: ["translucent", "composite"],
  },
];

export const COMING = [
  "Subdividing ordinary meshes: the dice serves b-reps only. A spike subdivides a mesh under a curvilinear route by the route's height, but it isn't wired in, so nothing subdivides a model under a route yet. The Tessellation tab lists what else isn't built.",
];
