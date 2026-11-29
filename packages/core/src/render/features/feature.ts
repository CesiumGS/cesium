/**
 * A render feature: the renderer half of a module, which draws content the
 * engine doesn't know (Gaussian splats first) inside the scene, in named
 * slots (CS-848; docs/design/content-source-seam.md, "Render passes that
 * modules register"). Public from alpha.1 (the owner's answer B to CS-841).
 *
 * - **Slots, not free order.** A feature's passes go in named slots, and
 *   `buildViewFrame` (render/view/viewFrame.ts) places each slot in the
 *   view's pass order, in one place. A pass declares what it reads and
 *   writes, as its slot does.
 * - **It says what it does for queries.** Whether it writes the ID target,
 *   gives a ray adapter and casts shadows: each declared, none defaulted
 *   (`checkDeclarations`), since a silent default would make picks lie.
 *   Its context holds it to them: a feature that doesn't write IDs and
 *   cast shadows draws only triangles with materials that are blended
 *   only, which the pick and shadow passes never draw (lines can't blend:
 *   the opaque pass draws them whatever their material, so it may not draw
 *   lines), and a feature that rays skip has its draws left out of every
 *   cast.
 * - **It reaches the GPU only through the seams** (CS-972). What it hands
 *   the engine is plain data, which the engine copies and checks once; the
 *   engine builds and keeps every object it later calls. Its scene passes
 *   list draws it made through its context, which the engine draws by
 *   their materials; its post passes are options the engine builds a
 *   `PostStage` from.
 *
 * Working names: the public API review (CS-102) names them.
 */
import type { CustomRows } from "../../scene/rows.ts";
import type { PostStageKind } from "../../scene/postStage.ts";
import type { UniformType } from "../../scene/uniforms.ts";
import type { DrawHandle } from "../../scene/world/types.ts";
import type { RenderFeatureContext } from "./context.ts";
import type { SplatSample } from "./splatPick.ts";

/**
 * The slots in the scene, in the order a view draws them:
 *
 * - `opaque`: with the surfaces. Writes color, depth and the ID target, and
 *   casts shadows.
 * - `translucent`: sorted with the blended surfaces, depth-tested against
 *   the opaque ones.
 * - `ground`: onto receivers, as imagery and decals are. Reserved: refused
 *   until the engine has its pass (the globe's imagery compositing, CS-555).
 *   When it opens, it takes entries of the engine's built-in kinds only,
 *   never a feature's own shading (CS-654's Q1, answered A).
 * - `overlay`: over the scene, after tone mapping (the owner's answer to
 *   CS-258). Reserved: refused until the engine has its pass.
 * @experimental
 */
export const RENDER_FEATURE_SCENE_SLOTS = Object.freeze([
  "opaque",
  "translucent",
  "ground",
  "overlay",
] as const);

/**
 * The post slots, as `PostStage`'s: `scene` (linear light), `exposed`
 * (after exposure) and `display` (encoded for the display).
 * @experimental
 */
export const RENDER_FEATURE_POST_SLOTS = Object.freeze([
  "scene",
  "exposed",
  "display",
] as const);

/** @experimental */
export type RenderFeatureSceneSlot =
  (typeof RENDER_FEATURE_SCENE_SLOTS)[number];
/** @experimental */
export type RenderFeaturePostSlot = (typeof RENDER_FEATURE_POST_SLOTS)[number];
/** @experimental */
export type RenderFeatureSlot = RenderFeatureSceneSlot | RenderFeaturePostSlot;

/**
 * A view's target a pass reads or writes: its color, its depth, or its ID
 * target (what picks and ID images read).
 * @experimental
 */
export type RenderFeatureTarget = "color" | "depth" | "ids";

/**
 * What each slot reads and writes, and so what a pass in it declares. A
 * post slot's pass reads and writes the chain's image (`color`) alone.
 */
export const SLOT_ACCESS: Readonly<
  Record<
    RenderFeatureSlot,
    {
      readonly reads: readonly RenderFeatureTarget[];
      readonly writes: readonly RenderFeatureTarget[];
    }
  >
> = Object.freeze({
  opaque: Object.freeze({
    reads: Object.freeze([]),
    writes: Object.freeze(["color", "depth", "ids"] as const),
  }),
  translucent: Object.freeze({
    reads: Object.freeze(["depth"] as const),
    writes: Object.freeze(["color"] as const),
  }),
  ground: Object.freeze({
    reads: Object.freeze(["depth"] as const),
    writes: Object.freeze(["color"] as const),
  }),
  overlay: Object.freeze({
    reads: Object.freeze(["depth"] as const),
    writes: Object.freeze(["color"] as const),
  }),
  scene: Object.freeze({
    reads: Object.freeze(["color"] as const),
    writes: Object.freeze(["color"] as const),
  }),
  exposed: Object.freeze({
    reads: Object.freeze(["color"] as const),
    writes: Object.freeze(["color"] as const),
  }),
  display: Object.freeze({
    reads: Object.freeze(["color"] as const),
    writes: Object.freeze(["color"] as const),
  }),
});

/**
 * Scene slots the engine has no pass for yet: a pass there is refused by
 * name, never dropped.
 */
const UNDRAWN_SLOTS: Readonly<Partial<Record<RenderFeatureSceneSlot, string>>> =
  Object.freeze({
    ground:
      "the engine has no pass that draws onto receivers yet (the globe's imagery compositing, CS-555, brings it)",
    overlay:
      "the engine has no pass that draws over the scene, after tone mapping, yet",
  });

/**
 * A pass in a scene slot: draws the feature made through its context. The
 * engine draws each by its material: one that is blended only
 * (`MaterialFlags.alphaBlend | MaterialFlags.blendedOnly`) in the
 * translucent passes alone, any other with the surfaces. The pass's list
 * is checked against its slot: a draw in `translucent` has a material that
 * is blended only, one in `opaque` has one that isn't.
 * @experimental
 */
export interface RenderFeatureScenePass {
  readonly slot: RenderFeatureSceneSlot;
  /** Its name, one per feature and view. */
  readonly name: string;
  /** What it reads: its slot's. */
  readonly reads: readonly RenderFeatureTarget[];
  /** What it writes: its slot's. */
  readonly writes: readonly RenderFeatureTarget[];
  /** Its draws, each one it added through its context. */
  readonly draws: readonly DrawHandle[];
}

/**
 * A value uniform of a feature's post stage, as `ValueUniform`.
 * @experimental
 */
export interface RenderFeatureStageUniform {
  readonly type: UniformType;
  readonly value?: number | readonly number[];
}

/**
 * A feature's post stage, as plain options: the engine copies them, checks
 * them, and builds the `PostStage` itself (`PostStageOptions`, without
 * what reaches past the slot: no `perView`, which would be handed the
 * view; no `reads` of depth or IDs; no `passes`, `textures`,
 * `allowUnboundedLoops` or `shadowGain`).
 * @experimental
 */
export interface RenderFeatureStageOptions {
  readonly kind: PostStageKind;
  /** What to call it in a readout. */
  readonly label: string;
  /**
   * WGSL defining `fn postStage(input: PostInput) -> vec4<f32>`, as
   * `PostStageOptions.shader`: its loops bounded, no binding or entry point
   * of its own. It reads the image before it (`postColor`, `postColorAt`).
   */
  readonly shader: string;
  readonly uniforms?: Readonly<Record<string, RenderFeatureStageUniform>>;
}

/**
 * A pass in a post slot: a stage the engine builds from `stage` and runs in
 * the view's chain after the view's own stages of that slot.
 * @experimental
 */
export interface RenderFeaturePostPass {
  readonly slot: RenderFeaturePostSlot;
  readonly name: string;
  readonly reads: readonly RenderFeatureTarget[];
  readonly writes: readonly RenderFeatureTarget[];
  readonly stage: RenderFeatureStageOptions;
}

/** @experimental */
export type RenderFeaturePass = RenderFeatureScenePass | RenderFeaturePostPass;

/**
 * A feature's hold on a post stage the engine built for it: its uniforms
 * and whether it runs, in every view it's in. Each call's outcome is
 * `RENDER_FEATURE_INLETS`'s: refused with a throw, and a call after the
 * feature ends throws.
 * @experimental
 */
export interface RenderFeatureStageHandle {
  setUniform(name: string, value: number | readonly number[]): void;
  setEnabled(enabled: boolean): void;
}

/**
 * What a feature adds its passes with, for one view, while its `register`
 * runs. Each pass is copied and checked as it's added, and refused with a
 * throw; a call after `register` returns throws (`RENDER_FEATURE_INLETS`).
 * A post pass gives back its stage's handle.
 * @experimental
 */
export interface RenderFeaturePassRegistrar {
  add(pass: RenderFeaturePass): RenderFeatureStageHandle | undefined;
}

/** The most a post pass's stage may hold, bytes: its WGSL and label, at 2 bytes per UTF-16 code unit. */
export const MAX_STAGE_BYTES = 256 * 1024;
/** The most value uniforms a feature's stage declares. */
export const MAX_STAGE_UNIFORMS = 32;
/** The most numbers one uniform's value has (a `mat4x4f`). */
export const MAX_UNIFORM_NUMBERS = 16;
/** The most draws one scene pass lists, and the most passes a feature adds in one view. */
export const MAX_PASS_DRAWS = 65_536;
export const MAX_FEATURE_PASSES = 64;

/** What an inlet does with what it is handed (CS-1049, rule 9). */
export interface InletOutcome {
  /** The most it takes in one call, bytes: strings at 2 bytes per UTF-16 code unit, numbers at 8. */
  readonly bytes: number;
  /** What a refusal does: throws to the feature. */
  readonly refusal: "throw" | "invalidate" | "drop";
  /** What a call after its container ends does. */
  readonly afterEnd: "throw" | "drop";
  /** What applies, and from when. */
  readonly apply: string;
}

/**
 * The outcomes of the inlets the engine hands a render feature beyond its
 * context, as data, in the form row 5 (CS-1512) gives every inlet: it moves
 * them into CS-1188's schema module (`boundary/schema.ts`) and generates the
 * table from them. The registrar's container is the `register` call it was
 * handed to; a stage handle's is the feature's registration.
 */
export const RENDER_FEATURE_INLETS: Readonly<Record<string, InletOutcome>> =
  Object.freeze({
    "RenderFeaturePassRegistrar.add": Object.freeze({
      bytes: MAX_STAGE_BYTES + MAX_STAGE_UNIFORMS * MAX_UNIFORM_NUMBERS * 8,
      refusal: "throw",
      afterEnd: "throw",
      apply:
        "the pass is the view's from this tick, until the feature is asked for its passes again; a refusal leaves the feature no passes in that view",
    }),
    "RenderFeatureStageHandle.setUniform": Object.freeze({
      bytes: MAX_UNIFORM_NUMBERS * 8,
      refusal: "throw",
      afterEnd: "throw",
      apply: "the stage's value in every view it's in, from the next tick",
    }),
    "RenderFeatureStageHandle.setEnabled": Object.freeze({
      bytes: 0,
      refusal: "throw",
      afterEnd: "throw",
      apply: "whether the stage runs in every view it's in, from the next tick",
    }),
  });

/**
 * What a feature knows of the view it registers passes for: plain numbers.
 * @experimental
 */
export interface RenderFeatureViewInfo {
  /** The view's size, pixels. */
  readonly width: number;
  readonly height: number;
  /** The view's bit in a draw's view mask (`FeatureDraws.setViewMask`). */
  readonly viewBit: number;
}

/**
 * A pixel a pick asks a splat feature about: in the view `view`, `x` right
 * and `y` down from its top left corner, pixels.
 * @experimental
 */
export interface RenderFeaturePixel {
  readonly x: number;
  readonly y: number;
  readonly view: RenderFeatureViewInfo;
}

/**
 * A feature that draws Gaussian splats and answers picks by CS-832's rule:
 * the pick names the splat where the accumulated opacity, front to back,
 * first reaches 0.5; nothing where it never does (`splatPick`). The engine
 * applies the rule to what `samples` gives, so a feature can't answer by
 * another.
 * @experimental
 */
export interface RenderFeatureSplatIds {
  readonly kind: "splats";
  /** The splats at a pixel of a view, with their opacity there, in any order. */
  samples(pixel: RenderFeaturePixel): readonly SplatSample[];
}

/**
 * Whether it writes the ID target: as surfaces do (`"surfaces"`, the nearest
 * wins), by the splat rule (`RenderFeatureSplatIds`), or not at all
 * (`"none"`: it's unpickable).
 * @experimental
 */
export type RenderFeatureIds = "surfaces" | "none" | RenderFeatureSplatIds;

/**
 * A ray's hit on a feature's own content: its distance along the ray, as a
 * share of `to - from` from 0 to 1; how far either way it may be, m; and
 * the ID it names.
 * @experimental
 */
export interface RenderFeatureRayHit {
  readonly t: number;
  readonly accuracy: number;
  readonly id?: string;
}

/**
 * How rays meet a feature's content, between two Earth-fixed points (m).
 * Declared for the API review: the engine's casts don't call it yet, and
 * meet the feature's draws as they meet any other.
 * @experimental
 */
export interface RenderFeatureRayAdapter {
  readonly kind: "adapter";
  castRay(
    from: readonly [number, number, number],
    to: readonly [number, number, number],
  ): RenderFeatureRayHit | undefined;
}

/**
 * What it does for queries, each declared: a feature that declares none of
 * the three is refused.
 * @experimental
 */
export interface RenderFeatureDeclarations {
  /** Whether it writes the ID target, and by which rule. */
  readonly ids: RenderFeatureIds;
  /** Its ray adapter, or `"skipped"`: every cast leaves its draws out. */
  readonly rays: RenderFeatureRayAdapter | "skipped";
  /** Whether it casts shadows. */
  readonly shadows: "casts" | "none";
}

/**
 * The renderer half of a module, one per renderer.
 * @experimental
 */
export interface RenderFeature {
  /** Its ID: the custom sink it reads (`ContentSinks.custom`). */
  readonly id: string;
  /** The renderer it's for: "webgpu" (a WebGL 2 one may come later, or never). */
  readonly renderer: "webgpu";
  readonly declares: RenderFeatureDeclarations;
  /** Makes its instance, with the context it reaches the GPU through. */
  create(context: RenderFeatureContext): RenderFeatureInstance;
}

/**
 * A feature at work, over one world.
 * @experimental
 */
export interface RenderFeatureInstance {
  /** Its rows changed: every batch of its custom sink, as held now. */
  sync?(rows: readonly CustomRows[]): void;
  /**
   * Its passes for one view, in named slots. The engine asks before any
   * world prepares its tick, so the draws it lists are the tick's.
   */
  register(
    slots: RenderFeaturePassRegistrar,
    view: RenderFeatureViewInfo,
  ): void;
  /**
   * Its end (CS-976's one word): it lets go of what it made, and the engine
   * then revokes its context. Called once, when its registration or its
   * world ends.
   */
  dispose(): void;
}

const fail = (feature: string, what: string): never => {
  throw new Error(`Render feature "${feature}": ${what}`);
};

/**
 * A feature's declarations, read once and checked: each of the three must
 * be there and be one the contract knows. Returns them frozen, as the
 * engine holds them.
 */
export function checkDeclarations(
  id: string,
  declares: RenderFeatureDeclarations | undefined,
): RenderFeatureDeclarations {
  if (typeof declares !== "object" || declares === null) {
    fail(
      id,
      "it declares nothing: say whether it writes IDs (`ids`), gives a ray adapter (`rays`) and casts shadows (`shadows`).",
    );
  }
  const { ids, rays, shadows } = declares!;
  const missing = [
    ids === undefined && "`ids`",
    rays === undefined && "`rays`",
    shadows === undefined && "`shadows`",
  ].filter((m): m is string => m !== false);
  if (missing.length > 0) {
    fail(
      id,
      `it doesn't declare ${missing.join(", ")}; nothing is assumed for a query.`,
    );
  }
  let checkedIds: RenderFeatureIds;
  if (ids === "surfaces" || ids === "none") {
    checkedIds = ids;
  } else if (
    typeof ids === "object" &&
    ids !== null &&
    ids.kind === "splats" &&
    typeof ids.samples === "function"
  ) {
    const samples = ids.samples.bind(ids);
    checkedIds = Object.freeze({ kind: "splats" as const, samples });
  } else {
    return fail(
      id,
      '`ids` is "surfaces", "none" or splats (`{ kind: "splats", samples }`).',
    );
  }
  let checkedRays: RenderFeatureRayAdapter | "skipped";
  if (rays === "skipped") {
    checkedRays = rays;
  } else if (
    typeof rays === "object" &&
    rays !== null &&
    rays.kind === "adapter" &&
    typeof rays.castRay === "function"
  ) {
    const castRay = rays.castRay.bind(rays);
    checkedRays = Object.freeze({ kind: "adapter" as const, castRay });
  } else {
    return fail(
      id,
      '`rays` is "skipped" or an adapter (`{ kind: "adapter", castRay }`).',
    );
  }
  if (shadows !== "casts" && shadows !== "none") {
    fail(id, '`shadows` is "casts" or "none".');
  }
  return Object.freeze({ ids: checkedIds, rays: checkedRays, shadows });
}

/**
 * Whether a feature declaring `declares` may draw with a material that
 * isn't blended only: the opaque, pick and shadow passes draw that, so
 * only a feature that writes IDs as surfaces do and casts shadows.
 */
export function drawsOpaque(declares: RenderFeatureDeclarations): boolean {
  return declares.ids === "surfaces" && declares.shadows === "casts";
}

/** Whether `a` and `b` name the same targets. */
function sameTargets(
  a: readonly RenderFeatureTarget[],
  b: readonly RenderFeatureTarget[],
): boolean {
  return a.length === b.length && a.every((t) => b.includes(t));
}

/** A post stage's options as the engine copied them: its own, frozen, plain. */
export interface CopiedStageOptions {
  readonly kind: PostStageKind;
  readonly label: string;
  readonly shader: string;
  readonly uniforms: Readonly<
    Record<
      string,
      {
        readonly type: UniformType;
        readonly value?: number | readonly number[];
      }
    >
  >;
}

/** A pass as the engine holds it: read once, copied, checked, frozen. */
export type CheckedPass =
  | {
      readonly slot: RenderFeatureSceneSlot;
      readonly name: string;
      readonly draws: readonly DrawHandle[];
    }
  | {
      readonly slot: RenderFeaturePostSlot;
      readonly name: string;
      readonly stage: CopiedStageOptions;
    };

/**
 * What the engine knows of a draw, for a pass's check: whether it's one of
 * the feature's own and still in the world, and whether its material is
 * blended only.
 */
export interface DrawFacts {
  own(draw: DrawHandle): boolean;
  blendedOnly(draw: DrawHandle): boolean;
  /** Whether its mesh is lines, which the opaque pass draws whatever the material. */
  lines(draw: DrawHandle): boolean;
}

/**
 * A data property's value, read once: an accessor is refused, so what's
 * checked is what's kept.
 */
function own(id: string, object: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(object, key);
  if (d === undefined) {
    return undefined;
  }
  if (!("value" in d)) {
    fail(id, `\`${key}\` is a getter; options are plain data.`);
  }
  return d.value;
}

/** Whether `value` is a plain object: made by a literal, not by a class. */
function plain(value: unknown): value is object {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const STAGE_KEYS = new Set(["kind", "label", "shader", "uniforms"]);

/**
 * A post pass's stage options, copied into the engine's own plain data:
 * refused if they aren't plain options, or hold anything past the slot.
 */
function copyStage(id: string, given: unknown): CopiedStageOptions {
  if (!plain(given)) {
    return fail(
      id,
      "a post pass's stage is plain options (`RenderFeatureStageOptions`), not a `PostStage`: the engine builds the stage.",
    );
  }
  for (const key of Reflect.ownKeys(given)) {
    if (typeof key !== "string" || !STAGE_KEYS.has(key)) {
      fail(
        id,
        `its stage's \`${String(key)}\` isn't one a feature's stage takes (kind, label, shader, uniforms): it would reach past its slot.`,
      );
    }
  }
  const kind = own(id, given, "kind");
  const label = own(id, given, "label");
  const shader = own(id, given, "shader");
  const uniforms = own(id, given, "uniforms");
  if (typeof kind !== "string" || typeof label !== "string") {
    fail(id, "its stage's `kind` and `label` are strings.");
  }
  if (typeof shader !== "string") {
    fail(id, "its stage's `shader` is WGSL text.");
  }
  // Its text, in one unit (2 bytes per UTF-16 code unit): the kind, label
  // and WGSL here, and each uniform's name below, all against one budget.
  let textBytes =
    ((kind as string).length +
      (label as string).length +
      (shader as string).length) *
    2;
  if (textBytes > MAX_STAGE_BYTES) {
    fail(
      id,
      `its stage's text (kind, label, WGSL and uniform names) is over ${MAX_STAGE_BYTES} bytes (2 bytes per UTF-16 code unit).`,
    );
  }
  const copied: Record<
    string,
    { readonly type: UniformType; readonly value?: number | readonly number[] }
  > = {};
  if (uniforms !== undefined) {
    if (!plain(uniforms)) {
      fail(id, "its stage's `uniforms` are plain options.");
    }
    const keys = Reflect.ownKeys(uniforms as object);
    if (keys.length > MAX_STAGE_UNIFORMS) {
      fail(id, `its stage declares over ${MAX_STAGE_UNIFORMS} uniforms.`);
    }
    for (const key of keys) {
      if (typeof key !== "string") {
        fail(id, "its stage's uniforms are named by strings.");
      }
      textBytes += (key as string).length * 2;
      if (textBytes > MAX_STAGE_BYTES) {
        fail(
          id,
          `its stage's text (kind, label, WGSL and uniform names) is over ${MAX_STAGE_BYTES} bytes (2 bytes per UTF-16 code unit).`,
        );
      }
      const declaration = own(id, uniforms as object, key as string);
      if (!plain(declaration)) {
        fail(id, `its stage's uniform \`${String(key)}\` is plain options.`);
      }
      const type = own(id, declaration as object, "type");
      const value = own(id, declaration as object, "value");
      if (typeof type !== "string") {
        fail(id, `its stage's uniform \`${String(key)}\` has a type.`);
      }
      let kept: number | readonly number[] | undefined;
      if (typeof value === "number" || value === undefined) {
        kept = value;
      } else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
        if ((value as ArrayLike<number>).length > MAX_UNIFORM_NUMBERS) {
          fail(
            id,
            `its stage's uniform \`${String(key)}\` has over ${MAX_UNIFORM_NUMBERS} numbers.`,
          );
        }
        kept = Object.freeze(Array.from(value as ArrayLike<number>, Number));
      } else {
        fail(
          id,
          `its stage's uniform \`${String(key)}\` has a number or numbers.`,
        );
      }
      copied[key as string] = Object.freeze({
        type: type as UniformType,
        ...(kept !== undefined && { value: kept }),
      });
    }
  }
  return Object.freeze({
    kind: kind as PostStageKind,
    label: label as string,
    shader: shader as string,
    uniforms: Object.freeze(copied),
  });
}

/**
 * One pass, read once, copied and checked against its slot and its draws:
 * refused with the reason, in the engine's words.
 */
export function checkPass(
  id: string,
  declares: RenderFeatureDeclarations,
  pass: RenderFeaturePass,
  facts: DrawFacts,
): CheckedPass {
  if (typeof pass !== "object" || pass === null) {
    return fail(id, "a pass is an object with a slot and a name.");
  }
  const { slot, name } = pass;
  const reads = Object.freeze([...(pass.reads ?? [])]);
  const writes = Object.freeze([...(pass.writes ?? [])]);
  if (typeof name !== "string" || name.length === 0) {
    fail(id, "a pass's name is a non-empty string.");
  }
  // The engine names a feature's stage "<feature>.<pass>": with no dot in a
  // pass's name, two features' stages can't share one.
  if (name.includes(".")) {
    fail(
      id,
      `a pass's name has no "." in it (the engine joins it to the feature's ID with one).`,
    );
  }
  if (typeof slot !== "string" || !Object.hasOwn(SLOT_ACCESS, slot)) {
    fail(
      id,
      `a pass's slot is one of ${[...RENDER_FEATURE_SCENE_SLOTS, ...RENDER_FEATURE_POST_SLOTS].join(", ")}.`,
    );
  }
  const access = SLOT_ACCESS[slot];
  if (
    !sameTargets(reads, access.reads) ||
    !sameTargets(writes, access.writes)
  ) {
    fail(
      id,
      `its pass in the ${slot} slot declares what that slot reads (${access.reads.join(", ") || "nothing"}) and writes (${access.writes.join(", ")}).`,
    );
  }
  if ((RENDER_FEATURE_POST_SLOTS as readonly string[]).includes(slot)) {
    const stage = copyStage(id, (pass as RenderFeaturePostPass).stage);
    return Object.freeze({
      slot: slot as RenderFeaturePostSlot,
      name,
      stage,
    });
  }
  const sceneSlot = slot as RenderFeatureSceneSlot;
  const undrawn = UNDRAWN_SLOTS[sceneSlot];
  if (undrawn !== undefined) {
    fail(id, `the ${sceneSlot} slot takes no pass: ${undrawn}.`);
  }
  const given = (pass as RenderFeatureScenePass).draws;
  if (!Array.isArray(given)) {
    fail(id, "a pass in a scene slot lists its draws.");
  }
  if ((given as readonly DrawHandle[]).length > MAX_PASS_DRAWS) {
    fail(id, `a pass lists over ${MAX_PASS_DRAWS} draws.`);
  }
  const draws = Object.freeze([...(given as readonly DrawHandle[])]);
  for (const draw of draws) {
    if (!facts.own(draw)) {
      fail(id, "a pass's draws are its own, still in the world.");
    }
    const blended = facts.blendedOnly(draw);
    if (sceneSlot === "translucent" && facts.lines(draw)) {
      fail(
        id,
        "a draw in the translucent slot is of triangles: lines can't blend, and the opaque pass draws them whatever their material.",
      );
    }
    if (sceneSlot === "translucent" && !blended) {
      fail(
        id,
        "a draw in the translucent slot has a material that is blended only (`MaterialFlags.alphaBlend | MaterialFlags.blendedOnly`), so only the translucent passes draw it.",
      );
    }
    if (sceneSlot === "opaque" && blended) {
      fail(
        id,
        "a draw in the opaque slot has a material that isn't blended only; the translucent passes alone draw that one.",
      );
    }
  }
  if (sceneSlot === "opaque" && draws.length > 0 && !drawsOpaque(declares)) {
    fail(
      id,
      'its draws in the opaque slot write the ID target and cast shadows, and it doesn\'t declare `ids: "surfaces"` and `shadows: "casts"`.',
    );
  }
  return Object.freeze({ slot: sceneSlot, name, draws });
}
