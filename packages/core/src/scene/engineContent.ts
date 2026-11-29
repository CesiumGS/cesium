// Loading content into an engine: models, tilesets and globes.
import { canonicalSource } from "./identity.ts";
import { Globe } from "../globe/Globe.ts";
import { GlobeImagery } from "../globe/GlobeImagery.ts";
import type { ImageryProvider } from "../globe/ImageryProvider.ts";
import type { TerrainProvider } from "../globe/TerrainProvider.ts";
import { TerrainSource } from "../globe/TerrainSource.ts";
import { bindToSource } from "../io/fetchProvider.ts";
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
  "clamping" | "ctx" | "loadGltf" | "tilesets" | "uploadModel" | "wake"
> {
  readonly scene: Pick<EngineScene, "workers">;
}

export function loadGltfFile(
  engine: ContentEngine,
  url: string | URL,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<GltfAsset> {
  const href = new URL(url, globalThis.location?.href).href;
  return engine.scene.workers.request<GltfAsset>(
    "gltf",
    gltfPayload(engine, href, options.headers),
    options.signal,
  );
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
  url: string,
  options: ContentDecode<A>,
): Promise<A> {
  const href = new URL(url, globalThis.location?.href).href;
  return engine.scene.workers.submit<GltfAsset, A>({
    type: "gltf",
    payload: gltfPayload(engine, href, options.headers),
    io: true,
    signal: options.signal,
    priority: options.priority,
    arrived: options.arrived,
    apply: options.apply,
    discard: closeImages,
  }).promise;
}

/** A "gltf" job's payload. */
function gltfPayload(
  engine: ContentEngine,
  href: string,
  headers: Record<string, string> | undefined,
): Record<string, unknown> {
  return {
    url: href,
    // Its buffers and images on other servers get none of them, and a
    // tile's content keeps its tileset's binding (fetchProvider.ts).
    headers: bindToSource(headers, href),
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
  return uploadModel({ clamping: engine.clamping }, world, asset, options);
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
    const base = new URL(url, globalThis.location?.href);
    const layer = base.pathname.endsWith(".json")
      ? base
      : new URL("layer.json", base.href.endsWith("/") ? base : `${base.href}/`);
    source = await TerrainSource.create(
      layer.href,
      options.headers,
      engine.scene.terrainLoader,
      { warnings: new Set() },
    );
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
          engine.requestRender();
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
        engine.requestRender();
      },
      () => {
        tileset.imageryPending = false;
        engine.requestRender();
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
