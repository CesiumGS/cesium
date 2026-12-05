// Loading content into an engine: models, tilesets and globes.
import { canonicalSource } from "./identity.ts";
import { Globe } from "../globe/Globe.ts";
import { GlobeImagery } from "../globe/GlobeImagery.ts";
import type { ImageryProvider } from "../globe/ImageryProvider.ts";
import type { TerrainProvider } from "../globe/TerrainProvider.ts";
import { TerrainSource } from "../globe/TerrainSource.ts";
import {
  RequestScope,
  rootResource,
  type ResourceRef,
} from "../io/requestPath.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import { Ellipsoid } from "../math/ellipsoid.ts";
import type { CustomShader } from "./CustomShader.ts";
import type { Engine, GlobeOptions } from "./Engine.ts";
import type { World } from "./World.ts";
import { requireEarthAnchor } from "./earthAnchor.ts";
import {
  type ModelResourceOptions,
  type ModelResource,
  uploadModel,
} from "./gltfModel.ts";
import type { ContentDecode } from "../streaming/DrawSink.ts";
import { Tileset3D } from "../streaming/Tileset3D.ts";
import { closeImages } from "../streaming/tilesetCasters.ts";
import type { TilesetOptions } from "../streaming/tilesetTypes.ts";
import type { EngineScene } from "./engineScene.ts";

/** Scene side: loading models and adopting tilesets. */
export interface ContentEngine extends Pick<
  Engine,
  | "clamping"
  | "ctx"
  | "loadGltf"
  | "modelAnimation"
  | "tilesets"
  | "uploadModel"
  | "wake"
> {
  readonly scene: Pick<EngineScene, "workers">;
}

export function loadGltfFile(
  engine: ContentEngine,
  url: string | URL,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<GltfAsset> {
  const href = new URL(url, globalThis.location?.href).href;
  // A scope from the model's URL and its headers, with no hook (CS-1626),
  // released when the load settles.
  const scope = new RequestScope({ root: href, headers: options.headers });
  return engine.scene.workers
    .request<GltfAsset>(
      "gltf",
      gltfPayload(engine, rootResource(scope)),
      options.signal,
    )
    .finally(() => scope.release());
}

/**
 * A tile's content decode as a job (CS-87, `TilesetHost.decodeContent`):
 * at the priority its tile was requested at, canceled by its tile's load,
 * and put in the upload queue in the engine's apply phase. It fetches, so
 * it is an I/O job: posted at once, the request scheduler bounds how many
 * are in flight, and none holds a CPU slot while it waits on the network.
 * A result that is never applied (canceled after it arrived, or its apply
 * step threw) has its images closed.
 */
export function decodeTileContent<A>(
  engine: ContentEngine,
  content: ResourceRef,
  options: ContentDecode<A>,
): Promise<A> {
  return engine.scene.workers.submit<GltfAsset, A>({
    type: "gltf",
    payload: gltfPayload(engine, content),
    io: true,
    signal: options.signal,
    priority: options.priority,
    arrived: options.arrived,
    apply: options.apply,
    discard: closeImages,
  }).promise;
}

/**
 * A "gltf" job's payload: the content's own address for the worker, and
 * its resource, which the pool keeps on the page (`WorkerPool`): the
 * worker never holds an inherited key or a header (CS-1626).
 */
function gltfPayload(
  engine: ContentEngine,
  content: ResourceRef,
): Record<string, unknown> {
  return {
    url: content.address,
    resource: content,
    // KTX2/Basis textures are transcoded to the engine's path: a block
    // format this device samples, else RGBA8.
    textureTarget: engine.ctx.paths.textureTranscode,
  };
}

export async function compileShader(
  engine: ContentEngine,
  shader: CustomShader,
): Promise<void> {
  await engine.ctx.shaders.compile(shader);
}

export async function loadModel(
  engine: ContentEngine,
  world: World,
  url: string | URL,
  options: ModelResourceOptions & {
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<ModelResource> {
  const { headers, signal, ...upload } = options;
  const asset = await engine.loadGltf(url, {
    ...(headers ? { headers } : {}),
    ...(signal ? { signal } : {}),
  });
  signal?.throwIfAborted();
  return engine.uploadModel(world, asset, {
    name: String(url).split("/").pop(),
    source: canonicalSource(String(url)),
    ...upload,
  });
}

export function uploadModelTo(
  engine: ContentEngine,
  world: World,
  asset: GltfAsset,
  options: ModelResourceOptions = {},
): ModelResource {
  return uploadModel(
    { clamping: engine.clamping, animation: engine.modelAnimation },
    world,
    asset,
    options,
  );
}

export async function loadTileset(
  engine: Engine,
  url: string | URL,
  options?: TilesetOptions,
): Promise<Tileset3D> {
  return Tileset3D.load(
    engine,
    undefined,
    new URL(url, globalThis.location?.href).href,
    options,
  );
}

export function adoptTileset(engine: ContentEngine, tileset: Tileset3D): void {
  engine.tilesets.push(tileset);
  engine.wake();
}

export async function addTileset(
  engine: Engine,
  world: World,
  url: string | URL,
  options?: TilesetOptions,
): Promise<Tileset3D> {
  const tileset = await Tileset3D.load(
    engine,
    world,
    new URL(url, globalThis.location?.href).href,
    options,
  );
  if (world.destroyed) {
    // Its world went while it loaded (a viewer disposed mid-startup).
    tileset.destroy();
    throw new Error("addTileset: the world was destroyed while it loaded");
  }
  engine.tilesets.push(tileset);
  engine.wake();
  return tileset;
}

export async function addTerrain(
  engine: Engine,
  world: World,
  url: string | URL | TerrainProvider,
  options: GlobeOptions = {},
): Promise<Globe> {
  requireEarthAnchor(options.anchor, "addTerrain", "a terrain globe");
  let source: TerrainSource;
  if (typeof url === "string" || url instanceof URL) {
    // The base is the root, keys included (CS-1626): `layer.json` is its
    // child, and inherits its query on its origin.
    const given = new URL(url, globalThis.location?.href);
    const opened = options.requestScope;
    if (opened && options.headers) {
      throw new Error(
        "addTerrain: headers can't be combined with a requestScope; the scope holds the content's credentials",
      );
    }
    const scope =
      opened ??
      new RequestScope({
        root: given,
        ...(options.headers ? { headers: options.headers } : {}),
      });
    const base = rootResource(scope);
    const layer = new URL(base.address).pathname.endsWith(".json")
      ? base.address
      : new URL(
          "layer.json",
          base.address.endsWith("/") ? base.address : `${base.address}/`,
        ).href;
    try {
      source = await TerrainSource.create(
        layer,
        undefined,
        engine.scene.terrainLoader,
        { warnings: new Set() },
        scope,
      );
    } catch (error) {
      scope.release();
      throw error;
    }
    // Released with the globe, whoever made it.
    source.ownedScope = scope;
  } else {
    // A provider on the terrain seam (CS-810) brings its own headers.
    source = TerrainSource.fromProvider(url, engine.scene.terrainLoader, {
      warnings: new Set(),
    });
  }
  if (world.destroyed) {
    // Its world went while the layer loaded (a viewer disposed mid-startup).
    throw new Error("addTerrain: the world was destroyed while it loaded");
  }
  source.jobs = engine.scene.workers;
  // The provider's required credits are the globe's, after the caller's
  // (an ion asset's); its per-tile credits come with each tile's content.
  const credits = source.provider?.attributions ?? [];
  return addGlobeSource(
    engine,
    world,
    source,
    credits.length > 0
      ? {
          ...options,
          attributions: [...(options.attributions ?? []), ...credits],
        }
      : options,
  );
}

export function addEllipsoid(
  engine: Engine,
  world: World,
  options: GlobeOptions = {},
): Globe {
  requireEarthAnchor(
    options.anchor,
    "addEllipsoid",
    "the bare ellipsoid globe",
  );
  const source = TerrainSource.ellipsoid(engine.scene.terrainLoader, {
    warnings: new Set(),
  });
  source.jobs = engine.scene.workers;
  return addGlobeSource(engine, world, source, options);
}

function addGlobeSource(
  engine: Engine,
  world: World,
  source: TerrainSource,
  options: GlobeOptions,
): Globe {
  const tileset = Globe.create(engine, world, source, {
    maximumScreenSpaceError: 2,
    ...options,
  });
  if (options.frame) {
    tileset.frame = options.frame;
  }
  // Tiles carry `h·n̂` while the globe's anchor is curvilinear by a height scale
  // on the same ellipsoid: exaggerating terrain is then exact in height,
  // with no fit. Under a profile (a ceiling) they carry `(n̂, h)` instead.
  source.wantsHeightNormal = () => {
    const scale = world.curvilinearMaps.heightScaleAt(tileset.anchor.slot);
    if (
      scale === undefined ||
      !scale.radii.every(
        (r, i) => Math.abs(r - Ellipsoid.WGS84.radii[i]!) <= 1e-3,
      )
    ) {
      return false;
    }
    return scale.profile ? "profile" : true;
  };
  // Tiles carry their parent's height per vertex while a view morphs LOD
  // transitions (`View.lodTransitions`).
  source.wantsMorph = () =>
    engine.views.some((view) => view.lodTransitions === "smooth");
  const drape = (provider: ImageryProvider) => {
    const imagery = new GlobeImagery(
      world.mirror.imagery,
      world,
      provider,
      engine.requests,
      engine.scene.workers,
      options.imageryOptions,
    );
    // Imagery cross-fades while a view morphs LOD transitions.
    imagery.fadeStart = (nowMs) =>
      engine.views.some((view) => view.lodTransitions === "smooth")
        ? Math.max(engine.scene.clock.seconds(nowMs), 1e-3)
        : 0;
    imagery.fadeSeconds = () => engine.scene.transitionSeconds;
    return imagery;
  };
  if (options.lights) {
    void Promise.resolve(options.lights).then(
      (provider) => {
        if (provider && engine.tilesets.includes(tileset)) {
          tileset.lights = new GlobeImagery(
            world.mirror.imagery,
            world,
            provider,
            engine.requests,
            engine.scene.workers,
            { role: "lights" },
          );
          engine.scene.revisions.bump("imagery");
        }
      },
      () => undefined,
    );
  }
  if (options.imagery instanceof Promise) {
    tileset.imageryPending = true;
    void options.imagery.then(
      (provider) => {
        if (engine.tilesets.includes(tileset)) {
          tileset.imagery = provider ? drape(provider) : undefined;
        }
        tileset.imageryPending = false;
        engine.scene.revisions.bump("imagery");
      },
      () => {
        tileset.imageryPending = false;
        engine.scene.revisions.bump("imagery");
      },
    );
  } else if (options.imagery) {
    tileset.imagery = drape(options.imagery);
  }
  engine.tilesets.push(tileset);
  engine.wake();
  return tileset;
}

export function removeTileset(engine: ContentEngine, tileset: Tileset3D): void {
  const index = engine.tilesets.indexOf(tileset);
  if (index >= 0) {
    engine.tilesets.splice(index, 1);
  }
  tileset.destroy();
  engine.wake();
}
