/**
 * What a render feature gets from the engine (CS-968's answer A, CS-972):
 * a context that reaches the GPU only through the seams
 * (docs/design/webgpu-seams-audit.md, "The seams in place"). A feature can
 * be a module from outside the engine, so the context is a boundary:
 *
 * - Nothing reachable from it is a WebGPU object (device, queue, encoder,
 *   buffer, texture, bind group) or an object that holds one (the engine,
 *   a world, a view, their raster data). It is plain data and functions,
 *   frozen, with no getters.
 * - Its draws go through the world's draw path, so their records are
 *   written by `DrawConstants` (per-draw constants), drawn by
 *   `DrawArguments` (draw arguments and geometry submission) and textured
 *   through the material record and `materialTexture` (bindless). A
 *   feature's look is a `CustomShader`, linked after the engine's surface
 *   units, and its images are the shader's texture uniforms, which the
 *   engine loads and binds. That shader's own code may not name the
 *   engine's tables or bind outside its uniforms (`shaderSeamBypasses`).
 * - Its rays go through the query interface (`SpatialQueries`), in its own
 *   world: a query names no world, view or tileset.
 * - It touches only what it made: a mesh, draw or material it didn't add
 *   through this context is refused, however its handle was come by. Its
 *   handles are frozen copies of the world's, which never reach it.
 * - It ends with the feature: `revoke` removes what it added and makes
 *   every later call throw.
 *
 * `test/renderFeatureSeams.test.ts` holds it to that: by the checker's view
 * of every type reachable from `RenderFeatureContext`, by a walk of the
 * built object on the fake device, and by the seams' bypass detectors run
 * over render feature modules from outside the engine. A later addition
 * (CS-848's passes in named slots, a feature's own rows) joins the same
 * tests: it is an opaque handle or plain data, never a GPU object.
 *
 * Working names: the public API review (CS-102) names them. Internal until
 * CS-848 exports `RenderFeature`.
 */
import type {
  QueryAnswer,
  RayAnswer,
  RayQuery,
  RayTarget,
  SpatialQueries,
  StandingQuery,
} from "../../query/queries.ts";
import type { CustomShader } from "../../scene/CustomShader.ts";
import type { MeshData } from "../../scene/meshes.ts";
import type { World } from "../../scene/World.ts";
import type {
  DrawHandle,
  DrawOptions,
  MaterialOptions,
  MeshHandle,
} from "../../scene/world/types.ts";

/**
 * A feature's draw: what `DrawOptions` it may set. Not a transform, anchor
 * or another draw's handle (the engine's placement), not a texture set
 * (it binds GPU views), not an identity (the engine's IDs).
 */
export type FeatureDrawOptions = Pick<
  DrawOptions,
  | "mesh"
  | "origin"
  | "model"
  | "radius"
  | "instances"
  | "color"
  | "unlit"
  | "material"
  | "doubleSided"
  | "shader"
  | "name"
  | "id"
  | "viewMask"
  | "solid"
  | "ground"
  | "collision"
>;

/**
 * The engine's tables a custom shader's own code shares a module with, and
 * may not name: they are read only through their seams' accessors
 * (`drawRecord`, `placementRow`, `materialTexture`) and the contract's
 * `readNamed`, `readInstance` and `readFragmentProperty`. Group 1 of
 * surface.slang and placement.slang, and group 2's material and property
 * textures; the test pins the list to the Slang.
 */
export const SEAM_TABLES: readonly string[] = [
  "records",
  "items",
  "vertices",
  "materials",
  "clipBoxes",
  "imagery",
  "imagerySampler",
  "placements",
  "pickIndices",
  "baseColorTexture",
  "metallicRoughnessTexture",
  "normalTexture",
  "occlusionTexture",
  "emissiveTexture",
  "baseColorSampler",
  "metallicRoughnessSampler",
  "normalSampler",
  "occlusionSampler",
  "emissiveSampler",
  "propertyTexture0",
  "propertyTexture1",
];

/** The units of a custom shader that hold its author's code (CustomShader's constructor names them). */
const AUTHORED_UNITS = new Set(["stages", "vertex stage", "fragment stage"]);
/** The first binding of group 2 a custom shader's uniforms take (scene/uniforms.ts `UNIFORM_BINDING`). */
const FIRST_UNIFORM_BINDING = 10;

/**
 * Where a custom shader's own code goes around the seams: a seam's table
 * named, or a binding declared outside its uniforms' range of group 2 (the
 * world's tables are group 1, a batch's material textures group 2's first
 * ten). Empty when it doesn't. A render feature's shader is refused for any.
 */
export function shaderSeamBypasses(shader: CustomShader): string[] {
  const out: string[] = [];
  const tables = new RegExp(String.raw`\b(?:${SEAM_TABLES.join("|")})\b`);
  for (const unit of shader.units) {
    if (!AUTHORED_UNITS.has(unit.name)) {
      continue;
    }
    const lines = unit.code
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .replace(/\/\/[^\n]*/g, "")
      .split("\n");
    lines.forEach((line, i) => {
      const named = tables.exec(line);
      if (named) {
        out.push(`${unit.name}:${i + 1} names ${named[0]}`);
      }
    });
    for (const d of unit.declarations) {
      const group = d.attributes?.group;
      if (d.kind !== "var" || group === undefined) {
        continue;
      }
      const binding = Number(d.attributes?.binding);
      if (group !== "2" || !(binding >= FIRST_UNIFORM_BINDING)) {
        out.push(
          `${unit.name}:${d.line} binds ${d.name} at group ${group}, binding ${d.attributes?.binding}`,
        );
      }
    }
  }
  return out;
}

/** A feature's material: the record's values, without texture references (they name a texture set's slots). */
export type FeatureMaterialOptions = Omit<MaterialOptions, "textures">;

/**
 * Geometry and draws, through the per-draw constants, draw-arguments and
 * geometry-submission seams.
 */
export interface FeatureDraws {
  /** Uploads a mesh into the world's arena (`World.addMesh`). */
  addMesh(mesh: MeshData): MeshHandle;
  /** Frees one of its meshes; its draws must be removed first. */
  removeMesh(mesh: MeshHandle): void;
  /** Adds a draw of one of its meshes, with one of its materials or the default. */
  addDraw(options: FeatureDrawOptions): DrawHandle;
  removeDraw(draw: DrawHandle): void;
  /** Whether the draw is one of its own and still in the world. */
  hasDraw(draw: DrawHandle): boolean;
  /** Linear RGBA tint, multiplied with the material. */
  setColor(draw: DrawHandle, color: readonly number[]): void;
  setVisible(draw: DrawHandle, visible: boolean): void;
  /** Views that draw it, one bit per view. */
  setViewMask(draw: DrawHandle, mask: number): void;
  /** One of its materials, or 0 for the default. */
  setMaterial(draw: DrawHandle, material: number): void;
  /** Its shader stages; undefined for the engine's. */
  setShader(draw: DrawHandle, shader: CustomShader | undefined): void;
}

/** Material records, read in Slang through `materialTexture` and the record (the bindless seam). */
export interface FeatureMaterials {
  /** Adds a material record and returns its index (`World.addMaterial`). */
  add(options: FeatureMaterialOptions): number;
  /** Drops one reference to one of its materials; its draws must be removed first. */
  remove(material: number): void;
}

/**
 * What a feature's rays may meet: the terrain, the draws, a body's
 * ellipsoid or impostor. Not a tileset: that is the engine's object.
 */
export type FeatureRayTarget = Exclude<RayTarget, { readonly kind: "tileset" }>;

/**
 * A feature's ray query: a `RayQuery` in its own world, which the context
 * names. It names no world, view or tileset, which are the engine's
 * objects; clips by view (`clips: "view"`) aren't for it.
 */
export type FeatureRayQuery = Omit<
  RayQuery,
  "world" | "view" | "targets" | "clips"
> & {
  readonly targets: readonly FeatureRayTarget[];
};

/** A ray's answer to a feature: what it hit is one of the query's own targets. */
export type FeatureRayAnswer = Omit<RayAnswer, "hit"> & {
  readonly hit?: Omit<NonNullable<RayAnswer["hit"]>, "target"> & {
    readonly target?: FeatureRayTarget;
  };
};

/** A query's answer to a feature (`QueryAnswer`). */
export type FeatureQueryAnswer = Omit<QueryAnswer, "rays"> & {
  readonly rays: readonly FeatureRayAnswer[];
};

/** Rays, through the query interface (`SpatialQueries`), in the feature's world. */
export interface FeatureRays {
  castRays(
    query: FeatureRayQuery,
    options?: { signal?: AbortSignal },
  ): Promise<FeatureQueryAnswer>;
  standing(
    query: () => FeatureRayQuery,
    listener: (answer: FeatureQueryAnswer) => void,
    options?: { everyTick?: boolean },
  ): StandingQuery;
}

/** What a render feature reaches the GPU through: the seams, and nothing else. */
export interface RenderFeatureContext {
  readonly draws: FeatureDraws;
  readonly materials: FeatureMaterials;
  /** Rays, through the query interface (`Engine.queries`). */
  readonly rays: FeatureRays;
}

/** The context and the engine's hold on it. */
export interface RenderFeatureGrant {
  readonly context: RenderFeatureContext;
  /**
   * Ends the context: removes the draws, meshes and materials it added, and
   * makes every later call throw. Idempotent.
   */
  revoke(): void;
}

/** A deep copy of a handle's plain data, frozen all the way down. */
function frozenCopy<T>(value: T): T {
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const copy = (
    Array.isArray(value)
      ? value.map((v: unknown) => frozenCopy(v))
      : Object.fromEntries(
          Object.entries(value).map(([k, v]) => [k, frozenCopy(v)]),
        )
  ) as T;
  return Object.freeze(copy);
}

/**
 * A context for a render feature named `feature`, over one world and the
 * engine's query interface.
 */
export function renderFeatureContext(
  feature: string,
  world: World,
  rays: SpatialQueries,
): RenderFeatureGrant {
  // What it was handed (frozen copies) → the world's own handles. A copy
  // can't be changed to name another mesh or draw, and the world's handle
  // never reaches the feature.
  const meshes = new Map<MeshHandle, MeshHandle>();
  const draws = new Map<DrawHandle, DrawHandle>();
  /** Its references to each material, one per `add`. */
  const materials = new Map<number, number>();
  let revoked = false;

  const live = (): void => {
    if (revoked) {
      throw new Error(`Render feature "${feature}": its context was revoked.`);
    }
  };
  const ownDraw = (draw: DrawHandle): DrawHandle => {
    live();
    const own = draws.get(draw);
    if (!own) {
      throw new Error(
        `Render feature "${feature}": that draw isn't one it added.`,
      );
    }
    return own;
  };
  const ownMesh = (mesh: MeshHandle, what: string): MeshHandle => {
    const own = meshes.get(mesh);
    if (!own) {
      throw new Error(`Render feature "${feature}": ${what}`);
    }
    return own;
  };
  const seamShader = (shader: CustomShader | undefined): void => {
    const bypasses = shader ? shaderSeamBypasses(shader) : [];
    if (bypasses.length > 0) {
      throw new Error(
        `Render feature "${feature}": ${shader!.label} goes around the seams (${bypasses.join("; ")}).`,
      );
    }
  };
  const ownMaterial = (material: number | undefined): void => {
    if (material !== undefined && material !== 0 && !materials.has(material)) {
      throw new Error(
        `Render feature "${feature}": material ${material} isn't one it added.`,
      );
    }
  };

  const featureDraws: FeatureDraws = Object.freeze({
    addMesh(mesh: MeshData): MeshHandle {
      live();
      const handle = world.addMesh(mesh);
      const copy = frozenCopy(handle);
      meshes.set(copy, handle);
      return copy;
    },
    removeMesh(mesh: MeshHandle): void {
      live();
      const own = ownMesh(mesh, "that mesh isn't one it added.");
      world.removeMesh(own);
      meshes.delete(mesh);
    },
    addDraw(options: FeatureDrawOptions): DrawHandle {
      live();
      const mesh = ownMesh(options.mesh, "a draw's mesh must be one it added.");
      ownMaterial(options.material);
      seamShader(options.shader);
      // Only the picked options: nothing else of the argument reaches the world.
      const draw = world.addDraw({
        mesh,
        origin: options.origin,
        model: options.model,
        radius: options.radius,
        instances: options.instances,
        color: options.color,
        unlit: options.unlit,
        material: options.material,
        doubleSided: options.doubleSided,
        shader: options.shader,
        name: options.name,
        id: options.id,
        viewMask: options.viewMask,
        solid: options.solid,
        ground: options.ground,
        collision: options.collision,
      });
      const copy = frozenCopy(draw);
      draws.set(copy, draw);
      return copy;
    },
    removeDraw(draw: DrawHandle): void {
      world.removeDraw(ownDraw(draw));
      draws.delete(draw);
    },
    hasDraw(draw: DrawHandle): boolean {
      live();
      const own = draws.get(draw);
      return own !== undefined && world.hasDraw(own);
    },
    setColor(draw: DrawHandle, color: readonly number[]): void {
      world.setColor(ownDraw(draw), color);
    },
    setVisible(draw: DrawHandle, visible: boolean): void {
      world.setVisible(ownDraw(draw), visible);
    },
    setViewMask(draw: DrawHandle, mask: number): void {
      world.setViewMask(ownDraw(draw), mask);
    },
    setMaterial(draw: DrawHandle, material: number): void {
      const own = ownDraw(draw);
      ownMaterial(material);
      world.setDrawMaterial(own, material);
    },
    setShader(draw: DrawHandle, shader: CustomShader | undefined): void {
      const own = ownDraw(draw);
      seamShader(shader);
      world.setDrawShader(own, shader);
    },
  });

  const featureMaterials: FeatureMaterials = Object.freeze({
    add(options: FeatureMaterialOptions): number {
      live();
      // Its values only: a texture reference names another set's slot.
      const material = world.addMaterial({ ...options, textures: undefined });
      materials.set(material, (materials.get(material) ?? 0) + 1);
      return material;
    },
    remove(material: number): void {
      live();
      const held = materials.get(material);
      if (held === undefined) {
        throw new Error(
          `Render feature "${feature}": material ${material} isn't one it added.`,
        );
      }
      if (held === 1) {
        materials.delete(material);
      } else {
        materials.set(material, held - 1);
      }
      world.removeMaterial(material);
    },
  });

  /**
   * Its query in its world, with only the fields a feature's query has:
   * nothing else of the argument reaches the interface.
   */
  const inWorld = (q: FeatureRayQuery): RayQuery => ({
    anchor: q.anchor,
    frame: q.frame,
    correction: q.correction,
    reportIn: q.reportIn,
    seconds: q.seconds,
    rays: q.rays,
    targets: q.targets.map((t): FeatureRayTarget => {
      if (typeof t === "string" || t.kind === "body" || t.kind === "impostor") {
        return t;
      }
      throw new Error(
        `Render feature "${feature}": a ray's target is the terrain, the draws or a body.`,
      );
    }),
    terrain: q.terrain,
    world,
  });
  /**
   * An answer as a feature sees it. A hit's target is one of its query's,
   * so never a tileset; one that were would lose its target, not hand the
   * tileset out.
   */
  const answerOf = (answer: QueryAnswer): FeatureQueryAnswer => {
    const engines = (r: RayAnswer): boolean =>
      typeof r.hit?.target === "object" && r.hit.target.kind === "tileset";
    if (!answer.rays.some(engines)) {
      return answer as FeatureQueryAnswer;
    }
    return {
      ...answer,
      rays: answer.rays.map((r): FeatureRayAnswer => {
        if (!engines(r)) {
          return r as FeatureRayAnswer;
        }
        const hit: Record<string, unknown> = { ...r.hit! };
        delete hit.target;
        return { ...r, hit: hit as FeatureRayAnswer["hit"] };
      }),
    };
  };
  // Its own façade over the query interface, so the engine's object isn't reachable.
  const featureRays: FeatureRays = Object.freeze({
    castRays(
      query: FeatureRayQuery,
      options?: { signal?: AbortSignal },
    ): Promise<FeatureQueryAnswer> {
      live();
      return rays.castRays(inWorld(query), options).then(answerOf);
    },
    standing(
      query: () => FeatureRayQuery,
      listener: (answer: FeatureQueryAnswer) => void,
      options?: { everyTick?: boolean },
    ): StandingQuery {
      live();
      const standing = rays.standing(
        () => inWorld(query()),
        (answer) => listener(answerOf(answer)),
        options,
      );
      return Object.freeze({ dispose: () => standing.dispose() });
    },
  });

  const context: RenderFeatureContext = Object.freeze({
    draws: featureDraws,
    materials: featureMaterials,
    rays: featureRays,
  });

  return Object.freeze({
    context,
    revoke(): void {
      if (revoked) {
        return;
      }
      revoked = true;
      for (const draw of draws.values()) {
        world.removeDraw(draw);
      }
      draws.clear();
      for (const mesh of meshes.values()) {
        world.removeMesh(mesh);
      }
      meshes.clear();
      for (const [material, held] of materials) {
        for (let i = 0; i < held; i++) {
          world.removeMaterial(material);
        }
      }
      materials.clear();
    },
  });
}
