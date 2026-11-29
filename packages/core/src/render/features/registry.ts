/**
 * The engine's side of render features (CS-848, CS-1049's row 2):
 * registering one over a world, handing it its rows, asking it for its
 * passes per view, building its post stages, and ending it. The feature
 * itself sees only its context (context.ts) and its pass registrar: plain
 * data and functions. What it hands the engine is copied and checked once
 * (feature.ts), and the engine builds and keeps every object it later calls.
 *
 * A world contains its features (docs/design/lifetime-and-boundary.md, rule
 * 1): their slot (`WorldFeatures`) is the world's, and ends when the world
 * does, newest feature first. Nothing here is keyed by an engine, a world
 * or a view (rule 5).
 */
import type { Engine } from "../../scene/Engine.ts";
import { PostStage } from "../../scene/postStage.ts";
import type { CustomRows } from "../../scene/rows.ts";
import type { World } from "../../scene/World.ts";
import type { DrawHandle } from "../../scene/world/types.ts";
import {
  isBlendedOnly,
  renderFeatureContext,
  type RenderFeatureGrant,
} from "./context.ts";
import {
  MAX_FEATURE_PASSES,
  MAX_UNIFORM_NUMBERS,
  RENDER_FEATURE_SCENE_SLOTS,
  checkDeclarations,
  checkPass,
  drawsOpaque,
  type CheckedPass,
  type RenderFeature,
  type RenderFeatureDeclarations,
  type RenderFeatureInstance,
  type RenderFeaturePass,
  type RenderFeaturePassRegistrar,
  type RenderFeatureSceneSlot,
  type RenderFeatureStageHandle,
  type RenderFeatureViewInfo,
} from "./feature.ts";

/**
 * A feature registered over a world: the host's hold on it.
 * @experimental
 */
export interface RenderFeatureRegistration {
  readonly id: string;
  /** What it declared, as the engine holds it. */
  readonly declares: RenderFeatureDeclarations;
  /** Asks it for its passes again, in every view, at the next tick. */
  refresh(): void;
  /**
   * Ends it: its instance is disposed and its context revoked. Its world's
   * end does the same. Idempotent.
   */
  dispose(): void;
}

/** A pass in a scene slot, placed: the engine's pass that draws its draws. */
export interface PlacedFeaturePass {
  readonly feature: string;
  readonly slot: RenderFeatureSceneSlot;
  readonly name: string;
  /** The engine's pass in the view's graph that draws it, by its draws' materials. */
  readonly drawnIn: "opaque" | "translucent";
  readonly draws: readonly DrawHandle[];
}

/** A view's passes from render features, in the order its graph runs them. */
export interface ViewFeaturePasses {
  /** What the view's features were told of it, frozen, shared by all of them. */
  readonly view: RenderFeatureViewInfo | undefined;
  /** Its scene slots' passes, by slot, then by feature, then as added. */
  readonly scene: readonly PlacedFeaturePass[];
  /** Its post slots' stages, as the engine built them, by feature, then as added. */
  readonly stages: readonly PostStage[];
}

/** A post stage the engine built for a feature, from the options it copied. */
interface BuiltStage {
  /** The copied options, as text: the same options give the same stage. */
  readonly key: string;
  readonly stage: PostStage;
  readonly handle: RenderFeatureStageHandle;
}

/** One feature over the world. */
interface Entry {
  readonly id: string;
  readonly declares: RenderFeatureDeclarations;
  readonly instance: RenderFeatureInstance;
  readonly grant: RenderFeatureGrant;
  /** The batches it was last synced with, by identity. */
  synced: readonly object[] | undefined;
  /** Its post stages, by pass name. */
  readonly stages: Map<string, BuiltStage>;
  /** Wakes the engine when one of its stages changes. */
  readonly wake: () => void;
  ended: boolean;
}

/**
 * What the slot reads of the engine: the whole `Engine`, so its published
 * declaration names no internal member of it.
 */
type SlotEngine = Engine;

function report(
  engine: Pick<Engine, "reportError">,
  id: string,
  what: string,
  error: unknown,
): void {
  const message = error instanceof Error ? error.message : String(error);
  engine.reportError("resource", `Render feature "${id}": ${what}: ${message}`);
}

/**
 * The render features over one world: the world's slot for them, which the
 * world contains (`World.contain`) and ends with itself.
 */
export class WorldFeatures {
  readonly entries: Entry[] = [];
  /** Bumped when what a feature registers may have changed. */
  revision = 0;
  /** The render (`EngineRaster.frameNumber`) its rows were last routed in. */
  private routed = -1;

  constructor(
    private readonly engine: SlotEngine,
    readonly world: World,
  ) {}

  /** Ends every feature over the world, newest first. */
  dispose(): void {
    for (const entry of [...this.entries].reverse()) {
      this.end(entry);
    }
  }

  /** Ends one feature: its stages, its instance, its context. */
  end(entry: Entry): void {
    if (entry.ended) {
      return;
    }
    entry.ended = true;
    const at = this.entries.indexOf(entry);
    if (at >= 0) {
      this.entries.splice(at, 1);
    }
    for (const built of entry.stages.values()) {
      built.stage.unwatch(entry.wake);
    }
    entry.stages.clear();
    try {
      entry.instance.dispose();
    } catch (error) {
      report(this.engine, entry.id, "its dispose threw", error);
    } finally {
      // Whatever its dispose did, its context ends with it.
      entry.grant.revoke();
      this.revision++;
      this.engine.requestRender();
    }
  }

  /**
   * Routes rows by the custom sink's ID, once a render: each feature gets the
   * rows that every content placed in this world holds in the custom sink
   * named by its ID, when they changed since it was last handed them.
   */
  routeRows(render: number): void {
    if (render === this.routed) {
      return;
    }
    this.routed = render;
    const contents = (this.engine.openSources?.contents ?? []).filter(
      (content) =>
        !content.destroyed &&
        content.items.some(
          (item) => !item.removed && item.world === this.world,
        ),
    );
    for (const entry of [...this.entries]) {
      if (entry.ended || !entry.instance.sync) {
        continue;
      }
      const rows: CustomRows[] = [];
      const held: object[] = [];
      for (const content of contents) {
        for (const each of content.rows.custom.get(entry.id)?.values() ?? []) {
          rows.push(each.batch);
          held.push(each);
        }
      }
      const last = entry.synced;
      if (
        last !== undefined &&
        last.length === held.length &&
        last.every((h, i) => h === held[i])
      ) {
        continue;
      }
      const first = last === undefined;
      entry.synced = held;
      if (first && held.length === 0) {
        continue; // nothing yet, and nothing it was handed before
      }
      try {
        entry.instance.sync(Object.freeze(rows));
      } catch (error) {
        report(this.engine, entry.id, "its sync threw", error);
      }
      // Its passes may list other draws now.
      this.revision++;
    }
  }
}

/** The world's feature slot, if any feature was registered over it. */
export function featuresOf(world: World): WorldFeatures | undefined {
  const slot = world.featureSlot;
  return slot instanceof WorldFeatures ? slot : undefined;
}

/**
 * Registers `feature` over `world`, a live world of `engine`, on a device
 * that can run it (WebGPU): checks its declarations (each of the three,
 * none defaulted), makes its context, which holds its draws to them, and
 * creates its instance. The world contains it. Its draws take produced or
 * validated WGSL and the engine's built-in kinds, never user Slang the
 * engine compiled in the page (CS-1400, CS-1458). Views of the world ask it
 * for its passes from the next tick.
 * @experimental
 */
export function registerRenderFeature(
  engine: Engine,
  world: World,
  feature: RenderFeature,
): RenderFeatureRegistration {
  return register(engine, world, feature, false);
}

/**
 * @internal An engine-internal feature: as `registerRenderFeature`, and its
 * draws may take shaders compiled from Slang in the page ("Slang inside",
 * CS-1400).
 */
export function registerEngineRenderFeature(
  engine: Engine,
  world: World,
  feature: RenderFeature,
): RenderFeatureRegistration {
  return register(engine, world, feature, true);
}

function register(
  engine: Engine,
  world: World,
  feature: RenderFeature,
  pageSlang: boolean,
): RenderFeatureRegistration {
  if (typeof feature !== "object" || feature === null) {
    throw new TypeError("registerRenderFeature: a feature is an object.");
  }
  const { id, renderer, declares, create } = feature;
  if (typeof id !== "string" || id.length === 0) {
    throw new TypeError(
      "registerRenderFeature: a feature's ID is a non-empty string.",
    );
  }
  if (!engine.worlds.includes(world) || world.destroyed) {
    throw new Error(
      `Render feature "${id}": it registers over a live world of this engine.`,
    );
  }
  if (renderer !== "webgpu") {
    throw new Error(
      `Render feature "${id}": its renderer is "webgpu", the engine's.`,
    );
  }
  if (engine.device.kind !== "webgpu") {
    throw new Error(
      `Render feature "${id}": this engine's device (${engine.device.kind}) can't run a WebGPU render feature.`,
    );
  }
  const checked = checkDeclarations(id, declares);
  if (typeof create !== "function") {
    throw new TypeError(`Render feature "${id}": it has no \`create\`.`);
  }
  let slot = featuresOf(world);
  if (slot?.entries.some((e) => e.id === id)) {
    throw new Error(
      `Render feature "${id}": one with that ID is registered over this world.`,
    );
  }
  const grant = renderFeatureContext(id, world, engine.queries, {
    opaque: drawsOpaque(checked),
    rays: checked.rays !== "skipped",
    pageSlang,
  });
  let instance: RenderFeatureInstance | undefined;
  try {
    instance = create.call(feature, grant.context);
    if (
      typeof instance !== "object" ||
      instance === null ||
      typeof instance.register !== "function" ||
      typeof instance.dispose !== "function"
    ) {
      throw new TypeError(
        `Render feature "${id}": its instance has \`register\` and \`dispose\`.`,
      );
    }
    // `create` is the feature's code: it may have registered over this
    // world itself, or ended it. Read the world's slot again and check the
    // ID again, so no second feature of one ID (or second slot) is made.
    if (world.destroyed) {
      throw new Error(
        `Render feature "${id}": its world ended while it was being created.`,
      );
    }
    slot = featuresOf(world);
    if (slot?.entries.some((e) => e.id === id)) {
      throw new Error(
        `Render feature "${id}": one with that ID is registered over this world.`,
      );
    }
  } catch (error) {
    // Its instance, if it made one, is let go of; its context ends.
    try {
      instance?.dispose?.();
    } catch {
      // Refused anyway: the registration's own error is the one thrown.
    }
    grant.revoke();
    throw error;
  }
  if (!slot) {
    slot = new WorldFeatures(engine, world);
    world.contain(slot);
    world.featureSlot = slot;
  }
  const entry: Entry = {
    id,
    declares: checked,
    instance,
    grant,
    synced: undefined,
    stages: new Map(),
    wake: () => engine.requestRender(),
    ended: false,
  };
  const features = slot;
  features.entries.push(entry);
  features.revision++;
  engine.requestRender();

  return Object.freeze({
    id,
    declares: checked,
    refresh(): void {
      if (!entry.ended) {
        features.revision++;
        engine.requestRender();
      }
    },
    dispose(): void {
      features.end(entry);
    },
  });
}

/**
 * The stage the engine built for a feature's post pass: the one it has if
 * the options are the same, else a new one, which it watches.
 */
function stageFor(
  entry: Entry,
  pass: Extract<CheckedPass, { stage: unknown }>,
): BuiltStage {
  const key = JSON.stringify([pass.slot, pass.stage]);
  const had = entry.stages.get(pass.name);
  if (had?.key === key) {
    return had;
  }
  const { kind, label, shader, uniforms } = pass.stage;
  const stage = new PostStage({
    name: `${entry.id}.${pass.name}`,
    slot: pass.slot,
    kind,
    label,
    shader,
    uniforms: uniforms as Record<
      string,
      { type: (typeof uniforms)[string]["type"]; value?: number | number[] }
    >,
  });
  had?.stage.unwatch(entry.wake);
  stage.watch(entry.wake);
  const live = (what: string): void => {
    if (entry.ended) {
      throw new Error(
        `Render feature "${entry.id}": its stage's ${what} after the feature ended.`,
      );
    }
  };
  const handle: RenderFeatureStageHandle = Object.freeze({
    setUniform(name: string, value: number | readonly number[]): void {
      live("setUniform");
      // Read once and bounded (RENDER_FEATURE_INLETS): a name, and a
      // number or at most a mat4x4f's numbers.
      if (typeof name !== "string") {
        throw new TypeError(
          `Render feature "${entry.id}": a uniform's name is a string.`,
        );
      }
      let copy: number | readonly number[];
      if (typeof value === "number") {
        copy = value;
      } else if (
        (Array.isArray(value) || ArrayBuffer.isView(value)) &&
        (value as ArrayLike<number>).length <= MAX_UNIFORM_NUMBERS
      ) {
        copy = Array.from(value as ArrayLike<number>, Number);
      } else {
        throw new TypeError(
          `Render feature "${entry.id}": a uniform's value is a number or at most ${MAX_UNIFORM_NUMBERS} numbers.`,
        );
      }
      stage.setUniform(name, copy);
    },
    setEnabled(enabled: boolean): void {
      live("setEnabled");
      stage.enabled = enabled === true;
    },
  });
  const built = { key, stage, handle };
  entry.stages.set(pass.name, built);
  return built;
}

const NO_PASSES: ViewFeaturePasses = Object.freeze({
  view: undefined,
  scene: Object.freeze([]),
  stages: Object.freeze([]),
});

/**
 * Asks every feature over `world` for its passes in one view, each copied
 * and checked as it's added. A feature whose passes are refused, or whose
 * `register` throws, is reported (an engine error, kind "resource") and has
 * none in that view; its draws are still drawn by their materials, which
 * its context held to its declarations.
 */
export function featurePassesFor(
  engine: Pick<Engine, "reportError">,
  world: World,
  given: RenderFeatureViewInfo,
): ViewFeaturePasses {
  const slot = featuresOf(world);
  if (!slot) {
    return NO_PASSES;
  }
  // One frozen copy, which every feature's `register` and every splat pick
  // in the view share: none can change what another is told.
  const { width, height, viewBit } = given;
  const info: RenderFeatureViewInfo = Object.freeze({ width, height, viewBit });
  const scene: PlacedFeaturePass[] = [];
  const stages: PostStage[] = [];
  // A copy: a feature's `register` may end another.
  for (const entry of [...slot.entries]) {
    if (entry.ended) {
      continue;
    }
    const { id, declares, grant } = entry;
    const passes: CheckedPass[] = [];
    const built: PostStage[] = [];
    let open = true;
    const registrar: RenderFeaturePassRegistrar = Object.freeze({
      add(pass: RenderFeaturePass): RenderFeatureStageHandle | undefined {
        if (!open) {
          throw new Error(
            `Render feature "${id}": its registrar is for its register call, which returned.`,
          );
        }
        if (passes.length >= MAX_FEATURE_PASSES) {
          throw new Error(
            `Render feature "${id}": it adds over ${MAX_FEATURE_PASSES} passes in one view.`,
          );
        }
        const checked = checkPass(id, declares, pass, {
          own: (draw) => grant.drawOf(draw) !== undefined,
          blendedOnly: (draw) =>
            isBlendedOnly(world, world.drawMaterial(grant.drawOf(draw)!) ?? 0),
          lines: (draw) =>
            world.draws.drawBatches[grant.drawOf(draw)!.index]?.mesh
              .topology === "line-list",
        });
        if (passes.some((p) => p.name === checked.name)) {
          throw new Error(
            `Render feature "${id}": it has a pass of that name in this view.`,
          );
        }
        passes.push(checked);
        if ("stage" in checked) {
          const stage = stageFor(entry, checked);
          built.push(stage.stage);
          return stage.handle;
        }
        return undefined;
      },
    });
    try {
      entry.instance.register(registrar, info);
    } catch (error) {
      report(engine, id, "its passes in a view are refused", error);
      continue;
    } finally {
      open = false;
    }
    stages.push(...built);
    for (const pass of passes) {
      if (!("stage" in pass)) {
        scene.push(
          Object.freeze({
            feature: id,
            slot: pass.slot,
            name: pass.name,
            drawnIn: pass.slot === "opaque" ? "opaque" : "translucent",
            draws: pass.draws,
          }),
        );
      }
    }
  }
  // By slot, in the order the view draws them; the sort is stable.
  scene.sort(
    (a, b) =>
      RENDER_FEATURE_SCENE_SLOTS.indexOf(a.slot) -
      RENDER_FEATURE_SCENE_SLOTS.indexOf(b.slot),
  );
  return Object.freeze({
    view: info,
    scene: Object.freeze(scene),
    stages: Object.freeze(stages),
  });
}
