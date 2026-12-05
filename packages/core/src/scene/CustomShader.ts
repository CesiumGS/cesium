import { attributeHash, metadataKey } from "../render/layout.ts";
import type {
  InstanceType,
  NamedDeclarations,
  NamedType,
} from "./slangStages.ts";
import { type StyleOutputName, styleReservedBySlot } from "./styleOutputs.ts";
import {
  CONTRACT_WGSL,
  SLANG_BRIDGE,
  slangAdapter,
  slangBridgeBoundary,
} from "./contract.ts";
import {
  blankComments,
  wgslUnit,
  type Boundary,
  type ShaderUnit,
} from "../shaders/link/index.ts";
import {
  uniformLayout,
  uniformsWgsl,
  writeUniform,
  type TextureUniform,
  type UniformDeclaration,
  type UniformLayout,
} from "./uniforms.ts";

export type { InstanceType, NamedType } from "./slangStages.ts";
export type { ShaderControl } from "./slangControls.ts";
export type { CompiledSlangEntry, SlangCache } from "./slangCache.ts";
import type { Jobs } from "../io/Jobs.ts";
import type { SlangCache } from "./slangCache.ts";
import type { ShaderControl } from "./slangControls.ts";
export type {
  TextureSource,
  TextureUniform,
  UniformDeclaration,
  UniformType,
  ValueUniform,
} from "./uniforms.ts";

/**
 * A user's shader stages for models and tilesets (docs/design/shaders.md, "Custom
 * shading"): WGSL against the contract (`VertexInput`, `VertexOutput`,
 * `FragmentInput`, generated here with the shader's own types, and the
 * engine's `MaterialOutput`), named as CesiumJS 1.x `CustomShader`'s:
 *
 *   fn vertexMain(vsInput: VertexInput, vsOutput: ptr<function, VertexOutput>)
 *   fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>)
 *
 * `vertexMain` moves the vertex in its mesh's own coordinates;
 * `fragmentMain` changes the glTF material's values (already sampled)
 * before lighting. Both run in every pass that draws the content, so
 * displaced geometry casts, occludes and picks where it is drawn. Either may
 * be left out (unchanged). Helpers and constants may sit beside them; names
 * the engine's shaders use are taken.
 *
 * **The time (interim, experimental).** It goes away: user shaders are to get
 * time only as declared IR viewer inputs (a phase over a declared period, and
 * the elapsed time since a declared start, in float64 on the CPU), CS-1403.
 * `vsInput.time` and `fsInput.time` (and `${view.time}` in a
 * style) are the shader clock: seconds since the engine started, in float32.
 * To keep it precise it is rebased about once an hour, when the engine takes
 * a whole number of hours (3,600 s each) off it: it drops by 3,600 s then,
 * and an animation that reads it directly jumps once an hour. To keep one
 * continuous, use a period that divides 3,600 (`sin(2π t / 12)`, say), or
 * pass `Engine.time` (seconds since the engine started, in float64, only
 * counting up) through a uniform, at the cost of float32's steps in it after
 * hours.
 *
 * Content using a shader draws with the default material until its
 * pipelines have compiled (in the background, once per distinct source),
 * and stays that way if they fail; the error is logged.
 *
 * Stages may be written in Slang against the `cesium` module
 * (shaders/cesium.slang): compiled at build time (scripts/slangShader.mjs,
 * the output passed as `wgsl`) or at runtime (`CustomShader.fromSlang`).
 *
 * **Placed items.** A scene item (`World.add`) at a placement other than 0
 * moves each vertex in model space before `vertexMain` runs, by its
 * parameter at that moment (`SceneItem.placement`, any finite number):
 *  - `vsInput.positionMC` is the placed position: the point as the item
 *    draws it, a blend of the design position and the second position, past
 *    either end when the parameter is. At placement 0 it is the mesh's own.
 *  - `vsInput.designPositionMC` is the mesh's own position, whatever the
 *    placement.
 *  - `fsInput.positionMC` is the DESIGN position (the mesh's own, before the
 *    placement and `vertexMain`), whatever the placement: a Pref, as
 *    RenderMan's reference position is. A procedural texture built on it
 *    stays on the surface as the parameter changes, and is the same on
 *    items placed differently. It is what `vsInput.designPositionMC` was at
 *    the vertices, interpolated. (Before, it was the position `vertexMain`
 *    returned; a pattern that wants that carries it in a named attribute.)
 *  - `vsInput.normalMC` is the normal after the placement: the mesh's normal
 *    turned by the placement's Jacobian (its cofactor matrix, normalized), so
 *    it is the normal of the surface as drawn, however steeply the placement
 *    bends it. A placement from a second position (a dual one) has no
 *    derivative in space and leaves the normal as stored. The tangent turns
 *    with the surface, keeping its handedness.
 *  - `positionEC` and `positionWC` are where it is drawn, as always.
 *  - `fsInput.truePositionEC` is where the content is, camera-relative like
 *    `positionEC`, before a curvilinear map (a vertical exaggeration, a reprojection
 *    fitted over a tile) draws it elsewhere: a height or a distance that is
 *    a property of the content, not the picture, is read from it (add the
 *    camera, `positionWC - positionEC`, for Earth-fixed coordinates).
 *    Where no curvilinear map acts on the draw it is `positionEC`.
 * Named attributes are read as stored. An item's own `shader` replaces the
 * tileset's (`customShader` or `style`) for that item; it doesn't combine
 * with it.
 */
export interface CustomShaderOptions {
  /** WGSL defining `vertexMain`. */
  vertex?: string;
  /** WGSL defining `fragmentMain`. */
  fragment?: string;
  /**
   * WGSL defining either stage or both, with their helpers, in place of
   * `vertex` and `fragment` (what the Slang paths produce).
   */
  wgsl?: string;
  /**
   * Vertex attributes the stages read, by the name they use
   * (`vsInput.attributes.temperature`, `fsInput.attributes.temperature`):
   * the glTF semantic they come from (`_TEMPERATURE`, `TEXCOORD_1`) and
   * their type. Interpolated for the fragment stage; zero where a mesh
   * hasn't the attribute. Together with `metadata` read by the fragment
   * stage, at most 16 float components (a draw passes four vec4f between its
   * stages; a vec3f takes 3, and 16 scalars fit). Style outputs a draw's
   * style uses take theirs first (styleOutputs.ts); none are used today.
   */
  attributes?: Record<string, { semantic: string; type: NamedType }>;
  /**
   * `EXT_structural_metadata` properties the stages read
   * (`vsInput.metadata.temperatures`, `fsInput.metadata.temperatures`), by
   * property ID, with their type: property attributes, offset and scale
   * applied. Zero where a mesh hasn't the property. The fragment stage's
   * count toward the 16 float components `attributes` shares; a property
   * only `vertexMain` reads can be declared `vertexOnly`, which takes no
   * room (`fsInput.metadata.<name>` then reads 0).
   */
  metadata?: Record<
    string,
    NamedType | { property: string; type: NamedType; vertexOnly?: boolean }
  >;
  /**
   * Per-instance values the stages read (`vsInput.instance.heading`,
   * `fsInput.instance.symbol`), by name: the instanced draw's stream fields
   * (`InstanceOptions.streams.layout`) with their types; exact in both
   * stages (integers too), zero where a draw hasn't them.
   */
  instance?: Record<string, InstanceType>;
  /**
   * Typed values and textures the stages read, by name: a value as
   * `uniforms.<name>`, a texture as `<name>` with its sampler
   * `<name>Sampler` (`textureSample(palette, paletteSampler, uv)`; in the
   * vertex stage `textureSampleLevel`). `setUniform` changes them. At most
   * 4 textures.
   */
  uniforms?: Record<string, UniformDeclaration>;
  /**
   * Controls for the shader's uniforms (a Slang shader's declared ones:
   * `[Slider(…)] uniform float x;`), for a host to show; set with
   * `setUniform`.
   */
  controls?: ShaderControl[];
  /**
   * The farthest `vertexMain` moves a vertex, in model units: it pads the
   * draws' culling bounds. Default 0.
   */
  displacement?: number;
  /** For error messages and GPU labels. */
  label?: string;
}

export interface SlangShaderOptions extends Omit<
  CustomShaderOptions,
  "vertex" | "fragment" | "wgsl"
> {
  /**
   * The Slang WebAssembly build's script (`slang-wasm.js`, about 8 MB
   * compressed with its wasm), loaded once, in a worker, on first use.
   * Default "/slang-wasm/slang-wasm.js".
   */
  slangUrl?: string;
  /**
   * Where compiled shaders are kept: by default IndexedDB (the same
   * shader, declarations and Slang release don't load the compiler
   * again); `false` for none, or any `SlangCache`.
   */
  cache?: SlangCache | false;
  /**
   * The engine's job system (`engine.jobs`): the compile runs in its
   * "slang" worker group, which keeps the compiler loaded for the next
   * compile and ends it with the engine. Without it, each compile starts
   * the compiler in a worker of its own and ends it afterwards.
   *
   * @deprecated Kept only until `fromSlang` is removed (CS-1403); the
   * runtime Slang-to-IR helper takes it from then on.
   */
  jobs?: Jobs;
}

export const DEFAULT_VERTEX_MAIN =
  "fn vertexMain(vsInput: VertexInput, vsOutput: ptr<function, VertexOutput>) {}";
export const DEFAULT_FRAGMENT_MAIN =
  "fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {}";

/** WGSL types of named attributes and metadata (float components). */
const READ: Record<
  NamedType,
  { components: number; read: string; unpack: string }
> = {
  f32: { components: 1, read: ".x", unpack: "#" },
  vec2f: { components: 2, read: ".xy", unpack: "#" },
  vec3f: { components: 3, read: ".xyz", unpack: "#" },
  vec4f: { components: 4, read: "", unpack: "#" },
  // Columns from the stream's (c0r0, c0r1, c1r0, c1r1), as glTF's MAT2.
  mat2x2f: { components: 4, read: "", unpack: "mat2x2f(#.xy, #.zw)" },
};

/**
 * The slots `VsOut` passes named values in (surfaceVertex.wgsl `named0`…),
 * each a vec4f. The slots are the last of a fragment stage's 16 inputs
 * (the engine's own varyings fill 9 locations, the 4 slots make 13, and
 * `front_facing`, `sample_mask` and `sample_index` count too), so there is
 * no room for more: a draw passes `MAX_NAMED * 4` float components between its stages.
 * The style outputs a draw's style uses take some of them first
 * (`styleReservedBySlot`); with none used, named values have all 16.
 */
export const MAX_NAMED = 4;

/**
 * The engine's own stages, for content without a custom shader: the
 * vertex unchanged, no named values, the material as it is.
 */
export const DEFAULT_STAGES = `fn cesiumVertexStage(v: CesiumVertex) -> CesiumVertexResult {
  return CesiumVertexResult(v.positionMC, v.normalMC,
    vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0));
}
fn cesiumFragmentStage(f: CesiumFragment, material: ptr<function, MaterialOutput>) {}
`;

/** A named value's place in the slots: which, and its first component. */
interface Place {
  slot: number;
  offset: number;
}

/**
 * Where each named value goes in `VsOut`'s four slots: the largest first,
 * each into the first slot with room (two floats and a vec2f share one).
 * Undefined if they don't fit.
 */
export function packNamed(
  types: readonly NamedType[],
  styleUsed: readonly StyleOutputName[] = [],
): Place[] | undefined {
  const { places, failed } = placeNamed(types, styleUsed);
  return failed === undefined ? places : undefined;
}

/**
 * `packNamed`'s work, with the index of the first value (largest first)
 * that found no slot with room, if one didn't.
 */
export function placeNamed(
  types: readonly NamedType[],
  styleUsed: readonly StyleOutputName[] = [],
): {
  places: Place[];
  failed?: number;
} {
  // The slots of the style outputs a draw uses come first (styleOutputs.ts).
  const used = styleReservedBySlot(MAX_NAMED, styleUsed);
  const places = new Array<Place>(types.length);
  const order = types
    .map((type, i) => ({ i, n: READ[type].components }))
    .sort((a, b) => b.n - a.n || a.i - b.i);
  for (const { i, n } of order) {
    const slot = used.findIndex((u) => u + n <= 4);
    if (slot < 0) {
      return { places, failed: i };
    }
    places[i] = { slot, offset: used[slot]! };
    used[slot]! += n;
  }
  return { places };
}

const SWIZZLE = "xyzw";

/**
 * WGSL for a shader's named attributes and metadata: their structs
 * (`Attributes`, `Metadata`), read per vertex from the mesh's directory
 * (opaque.wgsl `readNamed`), packed into the slots (`packNamed`) and read
 * back per fragment; with the contract and its stage functions.
 */
export function namedCode(
  named: NamedDeclarations,
  styleUsed: readonly StyleOutputName[] = [],
): string {
  const vertexOnly = new Set(named.vertexOnly ?? []);
  const fields = [
    ...Object.entries(named.attributes).map(([name, type]) => ({
      struct: "Attributes",
      name,
      type,
      key: named.semantics[name]!,
      passed: true,
    })),
    ...Object.entries(named.metadata).map(([name, type]) => ({
      struct: "Metadata",
      name,
      type,
      key: metadataKey(named.properties[name] ?? name),
      passed: !vertexOnly.has(name),
    })),
  ];
  // Only the fields the fragment stage may read are passed to it.
  const passed = fields.filter((f) => f.passed);
  const { places: passedPlaces, failed } = placeNamed(
    passed.map((f) => f.type),
    styleUsed,
  );
  if (failed !== undefined) {
    const floats = passed.reduce((n, f) => n + READ[f.type].components, 0);
    const misfit = passed[failed]!;
    throw new Error(
      `Custom shader: its attributes and metadata properties take ${floats} float components between the vertex and fragment stages. A draw passes ${MAX_NAMED} vec4f slots (${MAX_NAMED * 4} floats), and a value can't split across slots (a vec3f takes 3, a mat2x2f 4). ${misfit.name} (${misfit.type}) found no slot with room. Properties only vertexMain reads can be declared vertexOnly.`,
    );
  }
  const places = fields.map((f) => passedPlaces[passed.indexOf(f)]);
  // A value's slot read back, as its type's components.
  const slotRead = (i: number) => {
    const f = fields[i]!;
    const { slot, offset } = places[i]!;
    const n = READ[f.type].components;
    return `f.named${slot}.${SWIZZLE.slice(offset, offset + n)}`;
  };
  const lines: string[] = [CONTRACT_WGSL];
  for (const struct of ["Attributes", "Metadata"] as const) {
    const own = fields.filter((f) => f.struct === struct);
    const reader =
      struct === "Attributes" ? "vertexAttributes" : "vertexMetadata";
    const back =
      struct === "Attributes" ? "fragmentAttributes" : "fragmentMetadata";
    if (own.length === 0) {
      // WGSL has no empty structs.
      lines.push(
        `struct ${struct} { none: u32 };`,
        `fn ${reader}(directory: u32, vertexIndex: u32, feature: u32) -> ${struct} { return ${struct}(0u); }`,
        `fn ${back}(f: CesiumFragment) -> ${struct} { return ${struct}(0u); }`,
      );
      continue;
    }
    lines.push(
      `struct ${struct} { ${own.map((f) => `${f.name}: ${f.type}`).join(", ")} };`,
      `fn ${reader}(directory: u32, vertexIndex: u32, feature: u32) -> ${struct} {`,
      `  return ${struct}(${own
        .map((f) => {
          const value = `readNamed(directory, ${attributeHash(f.key)}u, vertexIndex, feature)${READ[f.type].read}`;
          return READ[f.type].unpack.replaceAll("#", `(${value})`);
        })
        .join(", ")});`,
      "}",
      `fn ${back}(f: CesiumFragment) -> ${struct} {`,
      `  return ${struct}(${own
        .map((f) => {
          if (!f.passed) {
            // Read only by the vertex stage: zero here (WGSL's zero value).
            return `${f.type}()`;
          }
          const varying = slotRead(fields.indexOf(f));
          if (struct === "Attributes") {
            return READ[f.type].unpack.replaceAll("#", varying);
          }
          // A property in a property texture is read here, per fragment;
          // else the interpolated attribute's (opaque.wgsl).
          const n = READ[f.type].components;
          const padded =
            n === 4 ? varying : `vec4f(${varying}${", 0.0".repeat(4 - n)})`;
          const value = `readFragmentProperty(f.directory, ${attributeHash(f.key)}u, f.texCoord0, f.localFeature, ${padded})${READ[f.type].read}`;
          return READ[f.type].unpack.replaceAll("#", `(${value})`);
        })
        .join(", ")});`,
      "}",
    );
  }
  // Each slot's components, from the values placed in it.
  const pack: string[] = [];
  const reserved = styleReservedBySlot(MAX_NAMED, styleUsed);
  for (let slot = 0; slot < MAX_NAMED; slot++) {
    const components = ["0.0", "0.0", "0.0", "0.0"];
    let any = false;
    fields.forEach((f, i) => {
      if (places[i]?.slot !== slot) {
        return;
      }
      any = true;
      const value = `${f.struct === "Attributes" ? "attributes" : "metadata"}.${f.name}`;
      const n = READ[f.type].components;
      const parts =
        f.type === "mat2x2f"
          ? [`${value}[0].x`, `${value}[0].y`, `${value}[1].x`, `${value}[1].y`]
          : n === 1
            ? [value]
            : Array.from({ length: n }, (_, c) => `${value}.${SWIZZLE[c]}`);
      parts.forEach((part, c) => {
        components[places[i]!.offset + c] = part;
      });
    });
    if (any) {
      // Only the components the style stage's outputs leave free: it writes
      // the reserved ones (styleOutputs.ts), and this must not zero them.
      const r = reserved[slot]!;
      const free = components.slice(r);
      pack.push(
        r === 0
          ? `  (*out).named${slot} = vec4f(${components.join(", ")});`
          : `  (*out).named${slot}.${SWIZZLE.slice(r)} = ${free.length === 1 ? free[0] : `vec${free.length}f(${free.join(", ")})`};`,
      );
    }
  }
  lines.push(
    "fn packNamed(attributes: Attributes, metadata: Metadata, out: ptr<function, CesiumVertexResult>) {",
    ...pack,
    "}",
  );
  lines.push(instanceCode(named.instance));
  return `${lines.join("\n")}\n`;
}

/** WGSL types of per-instance values, from `readInstance`'s raw bits. */
const INSTANCE: Record<InstanceType, string> = {
  f32: "bitcast<f32>(#.x)",
  vec2f: "bitcast<vec2f>(#.xy)",
  vec3f: "bitcast<vec3f>(#.xyz)",
  vec4f: "bitcast<vec4f>(#)",
  mat2x2f: "mat2x2f(bitcast<vec2f>(#.xy), bitcast<vec2f>(#.zw))",
  u32: "#.x",
  i32: "bitcast<i32>(#.x)",
};

/**
 * WGSL for a shader's per-instance values: `struct InstanceValues` and
 * `instanceValues(draw, instance)`, read from the draw's instance streams
 * (opaque.wgsl `readInstance`) in either stage, exactly.
 */
function instanceCode(instance: Record<string, InstanceType>): string {
  const fields = Object.entries(instance);
  if (fields.length === 0) {
    return [
      "struct InstanceValues { none: u32 };",
      "fn instanceValues(draw: u32, instance: u32) -> InstanceValues { return InstanceValues(0u); }",
    ].join("\n");
  }
  return [
    `struct InstanceValues { ${fields.map(([name, type]) => `${name}: ${type}`).join(", ")} };`,
    "fn instanceValues(draw: u32, instance: u32) -> InstanceValues {",
    `  return InstanceValues(${fields
      .map(([name, type]) =>
        INSTANCE[type].replaceAll(
          "#",
          `readInstance(draw, instance, ${attributeHash(name)}u)`,
        ),
      )
      .join(", ")});`,
    "}",
  ].join("\n");
}

/** A shader's declarations as the generators take them. */
function declarations(options: CustomShaderOptions): NamedDeclarations {
  const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const attributes: Record<string, NamedType> = {};
  const semantics: Record<string, string> = {};
  for (const [name, { semantic, type }] of Object.entries(
    options.attributes ?? {},
  )) {
    attributes[name] = type;
    semantics[name] = semantic;
  }
  // Metadata by field name: a property ID that isn't an identifier
  // (`building:material`) is read under another name.
  const metadata: Record<string, NamedType> = {};
  const properties: Record<string, string> = {};
  const vertexOnly: string[] = [];
  for (const [name, declared] of Object.entries(options.metadata ?? {})) {
    if (typeof declared === "string") {
      metadata[name] = declared;
    } else {
      metadata[name] = declared.type;
      properties[name] = declared.property;
      if (declared.vertexOnly) {
        vertexOnly.push(name);
      }
    }
  }
  const names = [...Object.keys(attributes), ...Object.keys(metadata)];
  for (const name of names) {
    if (!identifier.test(name) || name.startsWith("__")) {
      throw new Error(`Custom shader: "${name}" isn't a valid field name.`);
    }
  }
  for (const type of [
    ...Object.values(attributes),
    ...Object.values(metadata),
  ]) {
    if (!(type in READ)) {
      throw new Error(`Custom shader: unknown type "${type}".`);
    }
  }
  const instance = { ...options.instance };
  for (const [name, type] of Object.entries(instance)) {
    if (!identifier.test(name) || name.startsWith("__")) {
      throw new Error(`Custom shader: "${name}" isn't a valid field name.`);
    }
    if (!(type in INSTANCE)) {
      throw new Error(`Custom shader: unknown instance type "${type}".`);
    }
  }
  return { attributes, metadata, semantics, properties, vertexOnly, instance };
}

let nextId = 1;

export class CustomShader {
  /** Unique per shader object; batches key on it (0: the default). */
  readonly id = nextId++;
  /**
   * Its compilation units (docs/design/shaders.md, step 5), linked after the engine's
   * surface units: its stages (defaults filled in), the contract and its
   * named values' code, its uniforms' bindings.
   */
  readonly units: readonly ShaderUnit[];
  /** The units' WGSL joined: what pipelines are cached by. */
  readonly code: string;
  /** Its attributes and metadata (`CustomShaderOptions`). */
  readonly named: NamedDeclarations;
  /** Its uniforms' buffer layout and textures (`uniforms`). */
  readonly uniformLayout: UniformLayout;
  /**
   * Reads metadata per fragment (`readFragmentProperty`), so its pipelines
   * bind the texture set's property textures; others don't (docs/design/gpu-limits-and-capacities.md).
   */
  get readsPropertyTextures(): boolean {
    // As the compiler reads it: a call in a comment doesn't count.
    return (this.readsProperties ??= blankComments(this.code).includes(
      "readFragmentProperty(",
    ));
  }
  private readsProperties: boolean | undefined;
  /** The uniform buffer's contents (`uniformLayout.bytes`). */
  readonly uniformData: DataView;
  /** Each texture uniform's current declaration, by name. */
  readonly textures = new Map<string, TextureUniform>();
  /** Bumped when a value uniform changes (the buffer is written again). */
  uniformVersion = 0;
  /** Bumped when a texture uniform changes (its bindings are made again). */
  textureVersion = 0;
  readonly displacement: number;
  readonly label: string;
  /** Controls for its uniforms (`CustomShaderOptions.controls`). */
  readonly controls: readonly ShaderControl[];
  /**
   * Boundaries its units must meet besides the surface's: a Slang
   * shader's bridge (contract.ts `slangBridgeBoundary`).
   */
  readonly boundaries: readonly Boundary[];
  /** Slang's output: its matrices are written transposed (`writeUniform`). */
  private readonly slang: boolean;
  private readonly listeners = new Set<() => void>();
  private readonly enabledListeners = new Set<() => void>();
  private enabled_ = true;
  /**
   * @internal Whether it runs with the loop check lifted
   * (docs/design/wgsl-input.md, section 4.5): the validation sets it (CS-58).
   * A lost device suspends a lifted shader that was drawn (`Engine.suspended`).
   */
  loopCheckLifted = false;

  constructor(options: CustomShaderOptions) {
    const units: ShaderUnit[] = [];
    this.named = declarations(options);
    let slang = false;
    let boundaries: Boundary[] = [];
    if (options.wgsl !== undefined) {
      const stages = wgslUnit("stages", options.wgsl);
      const defines = (name: string) =>
        stages.declarations.some((d) => d.kind === "fn" && d.name === name);
      units.push(stages);
      // Slang's output (scripts/slangShader.mjs, `fromSlang`) defines the
      // bridge (contract.ts): the contract's stages call it.
      const bridged = {
        vertex: defines(SLANG_BRIDGE.vertex),
        fragment: defines(SLANG_BRIDGE.fragment),
      };
      if (bridged.vertex || bridged.fragment) {
        slang = true;
        units.push(
          wgslUnit("Slang adapter", slangAdapter(bridged, this.named)),
        );
        boundaries = [slangBridgeBoundary(bridged, this.named)];
      }
      if (!defines("vertexMain") && !bridged.vertex) {
        units.push(wgslUnit("default vertex stage", DEFAULT_VERTEX_MAIN));
      }
      if (!defines("fragmentMain") && !bridged.fragment) {
        units.push(wgslUnit("default fragment stage", DEFAULT_FRAGMENT_MAIN));
      }
    } else {
      units.push(
        wgslUnit("vertex stage", options.vertex ?? DEFAULT_VERTEX_MAIN),
        wgslUnit("fragment stage", options.fragment ?? DEFAULT_FRAGMENT_MAIN),
      );
    }
    units.push(wgslUnit("contract", namedCode(this.named)));
    const uniforms = options.uniforms ?? {};
    this.uniformLayout = uniformLayout(uniforms);
    this.slang = slang;
    this.boundaries = boundaries;
    // Group 2's bindings the stages declare themselves (Slang's output
    // does): the uniforms' are declared only where they don't.
    const declared = new Set(
      units.flatMap((u) =>
        u.declarations
          .filter((d) => d.kind === "var" && d.attributes?.group === "2")
          .map((d) => Number(d.attributes!.binding)),
      ),
    );
    const bindings = uniformsWgsl(this.uniformLayout, declared);
    if (bindings !== "") {
      units.push(wgslUnit("uniforms", bindings));
    }
    // What it links is fixed once made: its units, each unit and its code
    // can't be changed or swapped, so what a check read (a render
    // feature's, render/features/shaderSeam.ts) and what the pipelines
    // cached by `code` compiled are what's linked.
    this.units = Object.freeze(units.map((u) => Object.freeze(u)));
    this.code = units.map((u) => u.code).join("\n");
    this.boundaries = Object.freeze([...this.boundaries]);
    // Its uniforms' layout too: the bindings a check allows are the ones made.
    this.uniformLayout = Object.freeze({
      fields: Object.freeze(
        this.uniformLayout.fields.map((f) => Object.freeze({ ...f })),
      ),
      bytes: this.uniformLayout.bytes,
      textures: Object.freeze([...this.uniformLayout.textures]),
    }) as UniformLayout;
    for (const key of [
      "units",
      "code",
      "boundaries",
      "uniformLayout",
    ] as const) {
      Object.defineProperty(this, key, {
        writable: false,
        configurable: false,
      });
    }
    this.uniformData = new DataView(new ArrayBuffer(this.uniformLayout.bytes));
    for (const field of this.uniformLayout.fields) {
      const declaration = uniforms[field.name] as {
        value?: number | ArrayLike<number>;
      };
      writeUniform(this.uniformData, field, declaration.value, this.slang);
    }
    for (const name of this.uniformLayout.textures) {
      this.textures.set(name, uniforms[name] as TextureUniform);
    }
    this.controls = options.controls ?? [];
    this.displacement = Math.max(0, options.displacement ?? 0);
    this.label = options.label ?? `custom shader ${this.id}`;
  }

  /**
   * Changes a uniform: a value (number or components, matrices
   * column-major) or a texture's image. Content drawing with the shader
   * redraws.
   */
  setUniform(
    name: string,
    value: number | ArrayLike<number> | TextureUniform["value"],
  ): void {
    const texture = this.textures.get(name);
    if (texture) {
      if (typeof value === "number" || isArrayLike(value)) {
        throw new Error(`setUniform: ${name} is a texture.`);
      }
      this.textures.set(name, { ...texture, value });
      this.textureVersion++;
    } else {
      const field = this.uniformLayout.fields.find((f) => f.name === name);
      if (!field) {
        throw new Error(`setUniform: ${this.label} has no uniform ${name}.`);
      }
      if (typeof value !== "number" && !isArrayLike(value)) {
        throw new Error(`setUniform: ${name} is a value, not a texture.`);
      }
      writeUniform(this.uniformData, field, value, this.slang);
      this.uniformVersion++;
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Whether content draws with it. Content whose shader is off draws with
   * its default material, as while the shader compiles. A lost device turns
   * off a shader that ran with unbounded loops (`Engine.suspended` says
   * why), and it stays off, on the replacement device too, until this is
   * set back to true. Default true.
   */
  get enabled(): boolean {
    return this.enabled_;
  }
  set enabled(value: boolean) {
    if (value !== this.enabled_) {
      this.enabled_ = value;
      for (const listener of this.enabledListeners) {
        listener();
      }
    }
  }

  /** @internal Calls `listener` when `enabled` changes; returns the unsubscribe. */
  onEnabledChange(listener: () => void): () => void {
    this.enabledListeners.add(listener);
    return () => this.enabledListeners.delete(listener);
  }

  /** Calls `listener` on every `setUniform`; returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * A shader from Slang stages (`import cesium;`), compiled at runtime by
   * the Slang WebAssembly build in a worker. Rejects with Slang's
   * messages (lines in `source`).
   */
  static async fromSlang(
    source: string,
    options: SlangShaderOptions = {},
  ): Promise<CustomShader> {
    const { compileSlang } = await import("./slang.ts");
    const { wgsl, controls, uniforms } = await compileSlang(
      source,
      options.slangUrl,
      options,
      options.cache,
      // The deprecated option's own reader, until CS-1403.
      options.jobs,
    );
    const shader = new CustomShader({
      wgsl,
      // The options' uniforms and those the shader declared (`controls`),
      // in the order the compiled buffer has them.
      uniforms,
      controls,
      ...(options.instance ? { instance: options.instance } : {}),
      ...(options.attributes ? { attributes: options.attributes } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
      ...(options.displacement !== undefined
        ? { displacement: options.displacement }
        : {}),
      ...(options.label !== undefined ? { label: options.label } : {}),
    });
    compiledInPage.add(shader);
    return shader;
  }
}

/** Shaders `CustomShader.fromSlang` compiled from user Slang in the page. */
const compiledInPage = new WeakSet<CustomShader>();

/**
 * @internal Whether the engine compiled `shader` from user Slang in the page
 * (`CustomShader.fromSlang`): a public render feature may not draw with one
 * (CS-1400, CS-1458), and an engine-internal one may.
 *
 * This is a provenance fence, not enforcement. It tags the shader object,
 * not its WGSL: a page can rewrap the compiled text in a new `CustomShader`
 * and an untagged one results, which a public feature then takes. That is no
 * trust hole, since the shader seam (render/features/shaderSeam.ts) still
 * validates whatever a feature draws with. Whether the engine should refuse
 * the text itself, by recording what it compiled, or by taking WGSL only
 * through a validated input, is CS-1459's design to settle (CS-1458's
 * WGSL-as-input restructuring); nothing more is built here.
 */
export function compiledFromPageSlang(shader: CustomShader): boolean {
  return compiledInPage.has(shader);
}

function isArrayLike(value: unknown): value is ArrayLike<number> {
  return (
    Array.isArray(value) ||
    ArrayBuffer.isView(value) ||
    (typeof value === "object" &&
      value !== null &&
      typeof (value as { length?: unknown }).length === "number" &&
      !("width" in value))
  );
}
