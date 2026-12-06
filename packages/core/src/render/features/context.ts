/**
 * What a render feature gets from the engine (CS-968's answer A, CS-972):
 * a context that reaches the GPU only through the seams
 * (docs/design/webgpu-seams-audit.md, "The seams in place"). A feature can
 * be a module from outside the engine, so the context is a boundary:
 *
 * - Nothing reachable from it is a WebGPU object (device, queue, encoder,
 *   buffer, texture, bind group) or an object that holds one (the engine,
 *   a world, a view, their raster data). It is plain data and functions,
 *   frozen, with no getters, and so is everything it hands out: handles,
 *   ray answers, standing queries, errors.
 * - Its draws go through the world's draw path, so their records are
 *   written by `DrawConstants` (per-draw constants), drawn by
 *   `DrawArguments` (draw arguments and geometry submission) and textured
 *   through the material record and `materialTexture` (bindless). A
 *   feature's look is a `CustomShader`, linked after the engine's surface
 *   units, and its images are the shader's texture uniforms, which the
 *   engine loads and binds. That shader may not name the engine's tables or
 *   bind outside its own uniforms (`shaderSeam.ts`): checked when a draw
 *   takes it, and again on the units the surface links.
 * - Its rays go through the query interface (`SpatialQueries`), in its own
 *   world: a query names no world, view or tileset.
 * - It touches only what it made: a mesh, draw or material it didn't add
 *   through this context is refused, however its handle was come by. Its
 *   handles are frozen copies of the world's, which never reach it.
 * - It ends with the feature: `revoke` removes what it added, disposes its
 *   standing queries, lets go of its shaders' buffers and textures, and
 *   makes every later call throw.
 *
 * **What it promises, and to whom.** A render feature is code a host
 * registers, and that is trusted code (the owner's answer A to CS-1187).
 * The context guarantees snapshot semantics (each argument is read once:
 * what's checked is what's used), work bounded by what the feature asks
 * for, and error text the engine wrote, with none of the feature's values
 * in it. It doesn't contain hostile code in the same realm: a feature that
 * rewrites built-ins (`GPUDevice.prototype`, `Object.prototype`) is outside
 * the promise. Isolating untrusted features is CS-1190's exploration.
 *
 * `test/renderFeatureSeams.test.ts` holds it to that: by the checker's view
 * of every type reachable from `RenderFeatureContext`, by a walk of the
 * built object on the fake device that calls each of its functions and
 * walks what comes back, and by the seams' bypass detectors run over render
 * feature modules from outside the engine. A later addition (CS-848's
 * passes in named slots, a feature's own rows) joins the same tests: it is
 * an opaque handle or plain data, never a GPU object.
 *
 * Working names: the public API review (CS-102) names them. Public from
 * alpha.1 with `RenderFeature` (render/features/feature.ts, CS-848).
 */
import type {
  QueryAnswer,
  RayAnswer,
  RayQuery,
  RayTarget,
  SpatialQueries,
  StandingQuery,
} from "../../query/queries.ts";
import {
  CustomShader,
  compiledFromPageSlang,
} from "../../scene/CustomShader.ts";
import type { MeshData } from "../../scene/meshes.ts";
import type { World } from "../../scene/World.ts";
import type {
  DrawHandle,
  DrawOptions,
  MaterialOptions,
  MeshHandle,
} from "../../scene/world/types.ts";
import { markFeatureShader, shaderSeamBypasses } from "./shaderSeam.ts";
import {
  MATERIAL_FLAGS_WORD,
  MATERIAL_WORDS,
  MaterialFlags,
} from "../layout.ts";
import { excludeFromRays } from "../../scene/world/rayExclusions.ts";

/**
 * What a feature's declarations allow its draws (CS-848), as the engine
 * holds them: `opaque`, a material that isn't blended only (the opaque,
 * pick and shadow passes draw it); `rays`, its draws met by rays (else
 * every cast leaves them out). Both true for a context made without
 * declarations.
 */
export interface RenderFeatureRules {
  readonly opaque: boolean;
  readonly rays: boolean;
  /**
   * Whether its draws may take a shader the engine compiled from user
   * Slang in the page (`CustomShader.fromSlang`): an engine-internal
   * feature's may, a public one's never (CS-1400, CS-1458), which draws with
   * produced or validated WGSL and the engine's built-in kinds.
   */
  readonly pageSlang: boolean;
}

const ANY_DRAW: RenderFeatureRules = Object.freeze({
  opaque: true,
  rays: true,
  pageSlang: true,
});

/** Whether material `material` of `world` is blended only, so only the translucent passes draw it. */
export function isBlendedOnly(
  world: { readonly draws: { readonly materialsU32: Uint32Array } },
  material: number,
): boolean {
  const both = MaterialFlags.alphaBlend | MaterialFlags.blendedOnly;
  const flags =
    world.draws.materialsU32[material * MATERIAL_WORDS + MATERIAL_FLAGS_WORD];
  return flags !== undefined && (flags & both) === both;
}

export { SEAM_TABLES, shaderSeamBypasses } from "./shaderSeam.ts";

/**
 * A feature's draw: what `DrawOptions` it may set. Not a transform, anchor
 * or another draw's handle (the engine's placement), not a texture set
 * (it binds GPU views), not an identity (the engine's IDs).
 * @experimental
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
 * A feature's material: the record's values, without texture references (they name a texture set's slots).
 * @experimental
 */
export type FeatureMaterialOptions = Omit<MaterialOptions, "textures">;

/**
 * Geometry and draws, through the per-draw constants, draw-arguments and
 * geometry-submission seams.
 * @experimental
 */
export interface FeatureDraws {
  /** Uploads a mesh into the world's arena (`World.addMesh`). */
  addMesh(mesh: MeshData): MeshHandle;
  /** Frees one of its meshes; refused while its draws use it. */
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

/**
 * Material records, read in Slang through `materialTexture` and the record (the bindless seam).
 * @experimental
 */
export interface FeatureMaterials {
  /** Adds a material record and returns its index (`World.addMaterial`). */
  add(options: FeatureMaterialOptions): number;
  /** Drops one reference to one of its materials; refused for the last while its draws use it. */
  remove(material: number): void;
}

/**
 * What a feature's rays may meet: the terrain, the draws, a body's
 * ellipsoid or impostor. Not a tileset: that is the engine's object.
 * @experimental
 */
export type FeatureRayTarget = Exclude<RayTarget, { readonly kind: "tileset" }>;

/**
 * A feature's ray query: a `RayQuery` in its own world, which the context
 * names. It names no world, view or tileset, which are the engine's
 * objects; clips by view (`clips: "view"`) aren't for it.
 * @experimental
 */
export type FeatureRayQuery = Omit<
  RayQuery,
  "world" | "view" | "targets" | "clips"
> & {
  readonly targets: readonly FeatureRayTarget[];
};

/**
 * A ray's answer to a feature: what it hit is one of the query's own targets.
 * @experimental
 */
export type FeatureRayAnswer = Omit<RayAnswer, "hit"> & {
  readonly hit?: Omit<NonNullable<RayAnswer["hit"]>, "target"> & {
    readonly target?: FeatureRayTarget;
  };
};

/**
 * A query's answer to a feature (`QueryAnswer`).
 * @experimental
 */
export type FeatureQueryAnswer = Omit<QueryAnswer, "rays"> & {
  readonly rays: readonly FeatureRayAnswer[];
};

/**
 * Rays, through the query interface (`SpatialQueries`), in the feature's world.
 * @experimental
 */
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

/**
 * What a render feature reaches the GPU through: the seams, and nothing else.
 * @experimental
 */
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
   * Ends the context: removes the draws, meshes and materials it added,
   * disposes its standing queries, lets go of its shaders' buffers and
   * textures where no draw of the world uses them, and makes every later
   * call throw. Idempotent.
   */
  revoke(): void;
  /**
   * The world's handle for one of its draws still in the world, for the
   * engine's checks of its passes (render/features/registry.ts); undefined
   * for any other handle, and once revoked. The engine's side only: the
   * feature never sees the world's handle.
   */
  drawOf(draw: DrawHandle): DrawHandle | undefined;
}

/**
 * Every draw handle a feature's context handed out: the brand a pass's
 * draws are kept by at the registrar's inlet (render/features/inlets.ts),
 * by reference, as the engine finds its own draw by the handle it gave.
 * Which feature's, and whether it's still in the world, the pass's check
 * reads from its grant (`drawOf`).
 */
const FEATURE_DRAWS = new WeakSet<object>();

/** Whether `value` is a draw handle a render feature's context made. */
export function isFeatureDraw(value: object): boolean {
  return FEATURE_DRAWS.has(value);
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

/** Whether a shader's linked source is fixed: data properties that can't be written or redefined, as `CustomShader` makes them. */
function fixedSource(shader: CustomShader): boolean {
  return (["units", "code", "uniformLayout"] as const).every((key) => {
    const d = Object.getOwnPropertyDescriptor(shader, key);
    return d !== undefined && "value" in d && !d.writable && !d.configurable;
  });
}

/** What the context knows of one of its draws. */
interface OwnDraw {
  /** The world's handle. */
  readonly handle: DrawHandle;
  /** The mesh, as the feature was handed it. */
  readonly mesh: MeshHandle;
  material: number | undefined;
  shader: CustomShader | undefined;
}

/**
 * A context for a render feature named `feature`, over one world and the
 * engine's query interface, holding its draws to `rules` (what its
 * declarations allow).
 */
export function renderFeatureContext(
  feature: string,
  world: World,
  rays: SpatialQueries,
  rules: RenderFeatureRules = ANY_DRAW,
): RenderFeatureGrant {
  const {
    opaque: mayDrawOpaque,
    rays: metByRays,
    pageSlang: mayTakePageSlang,
  } = rules;
  // What it was handed (frozen copies) → the world's own handles. A copy
  // can't be changed to name another mesh or draw, and the world's handle
  // never reaches the feature.
  const meshes = new Map<MeshHandle, MeshHandle>();
  const draws = new Map<DrawHandle, OwnDraw>();
  /** Its references to each material, one per `add`. */
  const materials = new Map<number, number>();
  /** The shaders its draws took. */
  const shaders = new Set<CustomShader>();
  /** Its standing queries, as the query interface holds them. */
  const standings: StandingQuery[] = [];
  /** Its rays in flight: revoke aborts them, so none resolves to it. */
  const casts = new Set<AbortController>();
  let revoked = false;

  const fail = (what: string): never => {
    throw new Error(`Render feature "${feature}": ${what}`);
  };
  const live = (): void => {
    if (revoked) {
      fail("its context was revoked.");
    }
  };
  const ownDraw = (draw: DrawHandle): OwnDraw => {
    live();
    return draws.get(draw) ?? fail("that draw isn't one it added.");
  };
  const ownMesh = (mesh: MeshHandle, what: string): MeshHandle =>
    meshes.get(mesh) ?? fail(what);
  const ownMaterial = (material: number | undefined): void => {
    if (material !== undefined && material !== 0 && !materials.has(material)) {
      fail("that material isn't one it added.");
    }
    // The default (0) is opaque. The opaque, pick and shadow passes draw
    // what isn't blended only: only a feature that writes IDs as surfaces
    // do and casts shadows may draw with it.
    if (!mayDrawOpaque && !isBlendedOnly(world, material ?? 0)) {
      fail(
        "it declares it doesn't write IDs as surfaces do or cast shadows, so it draws only with a material that is blended only (`MaterialFlags.alphaBlend | MaterialFlags.blendedOnly`).",
      );
    }
  };
  const inUse = (uses: (own: OwnDraw) => boolean): boolean => {
    for (const own of draws.values()) {
      if (world.hasDraw(own.handle) && uses(own)) {
        return true;
      }
    }
    return false;
  };
  /** A shader it may draw with: a `CustomShader` as made, going around no seam. */
  const seamShader = (
    shader: CustomShader | undefined,
  ): CustomShader | undefined => {
    if (shader === undefined) {
      return undefined;
    }
    if (!(shader instanceof CustomShader) || !fixedSource(shader)) {
      fail("a draw's shader must be a CustomShader as the engine makes it.");
    }
    // A provenance fence (see `compiledFromPageSlang`): it refuses the
    // shader `CustomShader.fromSlang` returned, not WGSL copied out of one.
    if (!mayTakePageSlang && compiledFromPageSlang(shader)) {
      fail(
        "a public render feature's shader is WGSL, produced or validated, never user Slang the engine compiled in the page (`CustomShader.fromSlang`).",
      );
    }
    const bypasses = shaderSeamBypasses(shader);
    if (bypasses.length > 0) {
      fail(`its shader goes around the seams (${bypasses.join("; ")}).`);
    }
    markFeatureShader(shader);
    shaders.add(shader);
    return shader;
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
      if (inUse((d) => d.mesh === mesh)) {
        fail("its draws still use that mesh.");
      }
      world.removeMesh(own);
      meshes.delete(mesh);
    },
    addDraw(options: FeatureDrawOptions): DrawHandle {
      live();
      // Each option read once: what's checked is what's passed on, and
      // nothing else of the argument reaches the world.
      const {
        mesh,
        origin,
        model,
        radius,
        instances,
        color,
        unlit,
        material,
        doubleSided,
        shader,
        name,
        id,
        viewMask,
        solid,
        ground,
        collision,
      } = options;
      const worldMesh = ownMesh(mesh, "a draw's mesh must be one it added.");
      // Lines can't blend: the opaque pass draws them whatever their
      // material, and it writes the ID target and depth.
      if (!mayDrawOpaque && worldMesh.topology === "line-list") {
        fail(
          "it declares it doesn't write IDs as surfaces do or cast shadows, and a line mesh draws in the opaque pass, which writes the ID target, whatever its material.",
        );
      }
      ownMaterial(material);
      const checked = seamShader(shader);
      const handle = world.addDraw({
        mesh: worldMesh,
        origin,
        model,
        radius,
        instances,
        color,
        unlit,
        material,
        doubleSided,
        shader: checked,
        name,
        id,
        viewMask,
        solid,
        ground,
        collision,
      });
      if (!metByRays) {
        excludeFromRays(world, handle);
      }
      const copy = frozenCopy(handle);
      draws.set(copy, { handle, mesh, material, shader: checked });
      FEATURE_DRAWS.add(copy);
      return copy;
    },
    removeDraw(draw: DrawHandle): void {
      world.removeDraw(ownDraw(draw).handle);
      draws.delete(draw);
    },
    hasDraw(draw: DrawHandle): boolean {
      live();
      const own = draws.get(draw);
      return own !== undefined && world.hasDraw(own.handle);
    },
    setColor(draw: DrawHandle, color: readonly number[]): void {
      world.setColor(ownDraw(draw).handle, color);
    },
    setVisible(draw: DrawHandle, visible: boolean): void {
      world.setVisible(ownDraw(draw).handle, visible);
    },
    setViewMask(draw: DrawHandle, mask: number): void {
      world.setViewMask(ownDraw(draw).handle, mask);
    },
    setMaterial(draw: DrawHandle, material: number): void {
      const own = ownDraw(draw);
      ownMaterial(material);
      world.setDrawMaterial(own.handle, material);
      own.material = material;
    },
    setShader(draw: DrawHandle, shader: CustomShader | undefined): void {
      const own = ownDraw(draw);
      const checked = seamShader(shader);
      world.setDrawShader(own.handle, checked);
      own.shader = checked;
    },
  });

  const featureMaterials: FeatureMaterials = Object.freeze({
    add(options: FeatureMaterialOptions): number {
      live();
      // Its values only, read once: a texture reference names another set's slot.
      const material = world.addMaterial({ ...options, textures: undefined });
      materials.set(material, (materials.get(material) ?? 0) + 1);
      return material;
    },
    remove(material: number): void {
      live();
      const held =
        materials.get(material) ?? fail("that material isn't one it added.");
      if (held === 1 && inUse((d) => d.material === material)) {
        fail("its draws still use that material.");
      }
      if (held === 1) {
        materials.delete(material);
      } else {
        materials.set(material, held - 1);
      }
      world.removeMaterial(material);
    },
  });

  /** A target as the engine reads it: made here, its kind read once. */
  const targetOf = (t: FeatureRayTarget): FeatureRayTarget => {
    if (typeof t === "string") {
      return t;
    }
    const kind = t.kind;
    if (kind === "body" || kind === "impostor") {
      return Object.freeze({ kind, body: t.body });
    }
    return fail("a ray's target is the terrain, the draws or a body.");
  };
  /**
   * Its query in its world, made here with only the fields a feature's
   * query has, each read once.
   */
  const inWorld = (q: FeatureRayQuery): RayQuery => {
    const {
      anchor,
      frame,
      correction,
      reportIn,
      seconds,
      rays: asked,
      targets,
      terrain,
    } = q;
    return {
      anchor,
      frame,
      correction,
      reportIn,
      seconds,
      rays: Object.freeze(
        asked.map((r) => {
          const { from, to } = r;
          return Object.freeze({ from, to });
        }),
      ),
      targets: Object.freeze(targets.map(targetOf)),
      terrain,
      world,
    };
  };
  /**
   * An answer as a feature sees it: made here, the declared fields only. A
   * hit's target is one of its query's, so never a tileset; one that were
   * would lose its target, not hand the tileset out.
   */
  const rayAnswerOf = (r: RayAnswer): FeatureRayAnswer => {
    const hit = r.hit;
    const target = hit?.target;
    return Object.freeze({
      verdict: r.verdict,
      unknown: r.unknown,
      accuracy: r.accuracy,
      ...(r.clearance !== undefined && { clearance: r.clearance }),
      ...(hit !== undefined && {
        hit: Object.freeze({
          t: hit.t,
          position: hit.position,
          frame: hit.frame,
          seconds: hit.seconds,
          id: hit.id,
          basis: hit.basis,
          target:
            typeof target === "object" && target.kind === "tileset"
              ? undefined
              : target,
        }),
      }),
    });
  };
  const answerOf = (a: QueryAnswer): FeatureQueryAnswer =>
    Object.freeze({
      rays: Object.freeze(a.rays.map(rayAnswerOf)),
      revision: a.revision,
      final: a.final,
    });

  // Its own façade over the query interface, so the engine's object isn't reachable.
  const featureRays: FeatureRays = Object.freeze({
    castRays(
      query: FeatureRayQuery,
      options?: { signal?: AbortSignal },
    ): Promise<FeatureQueryAnswer> {
      live();
      const signal = options?.signal;
      const cast = new AbortController();
      casts.add(cast);
      return rays
        .castRays(inWorld(query), {
          signal: signal ? AbortSignal.any([signal, cast.signal]) : cast.signal,
        })
        .then(
          (answer) => {
            casts.delete(cast);
            live();
            return answerOf(answer);
          },
          (error: unknown) => {
            casts.delete(cast);
            throw error;
          },
        );
    },
    standing(
      query: () => FeatureRayQuery,
      listener: (answer: FeatureQueryAnswer) => void,
      options?: { everyTick?: boolean },
    ): StandingQuery {
      live();
      const everyTick = options?.everyTick;
      const standing = rays.standing(
        () => inWorld(query()),
        (answer) => {
          if (!revoked) {
            listener(answerOf(answer));
          }
        },
        everyTick === undefined ? undefined : { everyTick },
      );
      standings.push(standing);
      return Object.freeze({
        dispose(): void {
          const index = standings.indexOf(standing);
          if (index >= 0) {
            standings.splice(index, 1);
          }
          standing.dispose();
        },
      });
    },
  });

  const context: RenderFeatureContext = Object.freeze({
    draws: featureDraws,
    materials: featureMaterials,
    rays: featureRays,
  });

  return Object.freeze({
    context,
    drawOf(draw: DrawHandle): DrawHandle | undefined {
      const own = revoked ? undefined : draws.get(draw);
      return own !== undefined && world.hasDraw(own.handle)
        ? own.handle
        : undefined;
    },
    revoke(): void {
      if (revoked) {
        return;
      }
      revoked = true;
      for (const cast of casts) {
        cast.abort(
          new Error(`Render feature "${feature}": its context was revoked.`),
        );
      }
      casts.clear();
      for (const standing of standings.splice(0)) {
        standing.dispose();
      }
      for (const own of draws.values()) {
        if (world.hasDraw(own.handle)) {
          world.removeDraw(own.handle);
        }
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
      // Its shaders' buffers and textures, once no draw in any world on
      // the context draws with them (`ShaderBindings` counts them): then a
      // later `setUniform` does no GPU work, and every cached group of
      // theirs is made anew if they're drawn again.
      for (const shader of shaders) {
        world.ctx.shaderBindings.releaseWhenUnused(shader);
      }
      shaders.clear();
    },
  });
}
