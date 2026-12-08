/// <reference lib="webworker" />
import { parseGltf } from "./gltfParse.ts";
import { settleWorkerFetch, workerFetch } from "./workerFetch.ts";
import {
  DECODER_SCOPE,
  settleWorkerData,
  workerDataProvider,
} from "./workerData.ts";
import { DECODER_DATA, useBundledFetch } from "./decoderWasm.ts";
import { useDecoderSource } from "./decoders.ts";
import { failedReply, requireOk } from "./fetchFailure.ts";
import { BUILT_IN_JOB_TYPES, WorkerDecoders } from "./workerDecoders.ts";
import { WorkerWasmModules } from "./workerWasm.ts";
import decodeGltf from "../gltf/gltfDecoder.ts";
import { GLTF_DECODER_MODULE } from "../gltf/modules.ts";
import { answerWatchdog } from "./workerWatchdog.ts";
import { ContentBudget, checkImage } from "./contentLimits.ts";
import {
  decodeQuantizedMesh,
  flatTerrainTile,
  upsampleTerrainTile,
  type Rectangle,
  type MorphSource,
  type TerrainRefitParent,
  type TerrainHeights,
} from "../globe/quantizedMesh.ts";
import { deviationFromParent } from "../globe/terrainRefit.ts";
import {
  TERRAIN_STITCH_JOB,
  runStitchJob,
  stitchTransfer,
  type StitchPayload,
} from "../globe/terrainSeams.ts";
import {
  FILL_TRIANGULATE_JOB,
  fillJobTransfer,
  triangulateFills,
  type FillJobPayload,
} from "../vector/fills.ts";
import {
  TERRAIN_LOCATE_JOB,
  TERRAIN_SAMPLE_JOB,
  locateTiles,
  sampleTerrain,
  terrainLocateTransfer,
  terrainSampleTransfer,
  type TerrainLocatePayload,
  type TerrainSamplePayload,
} from "../globe/terrainSample.ts";

/** Quantized-mesh with the extensions we decode, as 1.x requests it. */
const TERRAIN_ACCEPT =
  "application/vnd.quantized-mesh;extensions=octvertexnormals-metadata,application/octet-stream;q=0.9,*/*;q=0.01";
import type { TextureTranscodePath } from "../profile/paths.ts";
import {
  decodeSkyPack,
  fetchSkyPack,
  type FetchedSkyPack,
} from "../atmosphere/skyPack.ts";
import { withStarCells } from "../atmosphere/starCells.ts";
import { computeKernel, kernelImage } from "../render/post/glareKernel.ts";
import type { GlarePupil } from "../scene/observer.ts";
import {
  extractStars,
  type StarField,
  type StarMapFace,
} from "../atmosphere/stars.ts";

/**
 * Content worker. Each request is `{ id, type, ...payload }`; each reply is
 * `{ id, ok, result | error }` with large arrays and images transferred.
 * `{ id, type: "cancel" }` aborts request `id` (its fetches stop).
 */
const controllers = new Map<number, AbortController>();

// The engine's own decoder files through the page (CS-1626): the worker
// never fetches, so the page's rules and hooks see this request too.
useBundledFetch((url) => workerFetch(url, { kind: "engine" }));

/**
 * Decoders source kinds registered (`WorkerPool.loadDecoder`): their jobs'
 * requests go through the page's provider, as the built-in types' do. The
 * engine's own kinds' decoders (the `gltf` kind's, CS-556) are bundled
 * here, under reserved URLs that are never fetched.
 */
/** The WebAssembly modules this worker shares with the pool's others (CS-2004). */
const wasmModules = new WorkerWasmModules((message) =>
  self.postMessage(message),
);

const decoders = new WorkerDecoders(
  (url) =>
    url === GLTF_DECODER_MODULE
      ? Promise.resolve({ default: decodeGltf })
      : import(/* @vite-ignore */ url),
  (id, signal) => (url, init) =>
    workerFetch(url, {
      kind: "content",
      scope: id,
      signal,
      ...(init?.accept ? { accept: init.accept } : {}),
    }),
  (url, compile) => wasmModules.get(url, compile),
);

/** What a star field's reply hands over rather than copies. */
const starFieldBuffers = (field: StarField): ArrayBuffer[] =>
  [
    field.points,
    ...(field.cells ? [field.cells.table, field.cells.illuminance] : []),
    ...(field.glareStars ? [field.glareStars] : []),
    ...field.backgroundLevels.flat(),
  ].map((array) => array.buffer as ArrayBuffer);

self.onmessage = async (
  event: MessageEvent<{
    id: number;
    type: string;
    url: string;
    /** What KTX2 textures are transcoded to: the engine's `textureTranscode` path. */
    textureTarget: TextureTranscodePath;
    rect: Rectangle;
    skirtHeight: number | readonly number[];
    /** A terrain tile also carries `h·n̂` per vertex, or `(n̂, h)` for `"profile"` (`TerrainLoader`). */
    heightNormal?: true | "profile";
    /** A terrain tile also carries its nearest drawn ancestor's height per vertex, for geomorphing (`TerrainLoader`). */
    morph?: MorphSource;
    /** A terrain tile decoded for watertight seams (`TerrainLoader`, CS-1640). */
    watertight?: boolean;
    /** A terrain tile's parent surface: its deviation from it is measured here (`TerrainRefitParent`). */
    refit?: TerrainRefitParent;
    /** A terrain tile below the last level with data (`TerrainLoader`). */
    upsample?: {
      rect: Rectangle;
      heights?: TerrainHeights;
      url?: string;
      body?: ArrayBuffer;
    };
    /** A tile's bytes its provider fetched (imagery: a `Blob`; terrain: an `ArrayBuffer`). */
    body?: Blob | ArrayBuffer;
    /** "starMapFetch": the star map's six faces. */
    urls?: string[];
    /** "starMapDecode": the faces' files, as fetched. */
    faces?: ArrayBuffer[];
    /** "skyPackDecode": the pack's files, as fetched. */
    fetched?: FetchedSkyPack;
    /** "glareKernel": the pupil, and its grid. */
    aperture?: GlarePupil;
    size?: number;
    /** "skyPack": the manifest's name in the job's data provider. */
    manifest?: string;
  }>,
) => {
  // The watchdog's ping first: answered at once, whatever else is queued.
  if (
    answerWatchdog(event.data, (pong) => self.postMessage(pong)) ||
    settleWorkerFetch(event.data) ||
    settleWorkerData(event.data) ||
    wasmModules.settle(event.data) ||
    decoders.handleLoad(event.data)
  ) {
    return;
  }
  const { id, type } = event.data;
  if (type === DECODER_DATA) {
    // Its engine has a provider for the decoders' WebAssembly: read it on
    // the page, in the pool's decoder scope.
    useDecoderSource(workerDataProvider(DECODER_SCOPE));
    return;
  }
  if (type === "cancel") {
    controllers.get(id)?.abort();
    return;
  }
  const controller = new AbortController();
  controllers.set(id, controller);
  if (!BUILT_IN_JOB_TYPES.has(type) && decoders.has(type)) {
    // A registered decoder's job (a source kind's, CS-847); never one of
    // the built-in types, which no decoder takes (`decoderTypeRefusal`).
    void decoders
      .run(event.data, controller.signal, (reply, transfer) =>
        self.postMessage(reply, transfer),
      )
      .finally(() => controllers.delete(id));
    return;
  }
  // Requests go through the page's provider, with this job's headers there
  // (workerFetch.ts): the worker never holds them.
  const request = (
    url: string,
    kind: "content" | "terrain" | "imagery" | "asset",
    accept?: string,
  ) =>
    workerFetch(url, {
      kind,
      scope: id,
      signal: controller.signal,
      ...(accept ? { accept } : {}),
    });
  // A terrain tile's bytes: fetched here, or from a provider that fetched
  // them itself (`TerrainProvider.fetchTile`).
  const terrainBytes = async (
    body: Blob | ArrayBuffer | undefined,
    url: string,
  ): Promise<ArrayBuffer> => {
    if (body !== undefined) {
      // Never a fetch in its place: the provider took the request over.
      if (!(body instanceof ArrayBuffer)) {
        throw new Error(
          "terrain tile: its provider's bytes are not an ArrayBuffer",
        );
      }
      return body;
    }
    const response = await request(url, "terrain", TERRAIN_ACCEPT);
    requireOk(response, "terrain tile");
    return response.arrayBuffer();
  };
  try {
    const decodeOptions = {
      ...(event.data.heightNormal
        ? { heightNormal: event.data.heightNormal }
        : {}),
      ...(event.data.morph ? { morph: event.data.morph } : {}),
      ...(event.data.watertight ? { watertight: true } : {}),
    };
    if (type === "terrain" && event.data.url.startsWith("ellipsoid:")) {
      // The ellipsoid without terrain data: a flat tile, built here.
      const { asset, info, transfer } = flatTerrainTile(
        event.data.rect,
        event.data.skirtHeight,
        undefined,
        decodeOptions,
      );
      self.postMessage({ id, ok: true, result: { asset, info } }, transfer);
      return;
    }
    const upsample = event.data.upsample;
    if (type === "terrain" && upsample) {
      // Clipped from the nearest tile with data: from its heights, or from
      // its content again once they left the cache.
      const start = performance.now();
      let heights = upsample.heights;
      let bytes = 0;
      if (!heights) {
        const buffer = await terrainBytes(upsample.body, upsample.url!);
        bytes = buffer.byteLength;
        heights = decodeQuantizedMesh(buffer, upsample.rect, 0).info.heights!;
      }
      const decodeStart = performance.now();
      const { asset, info, transfer } = upsampleTerrainTile(
        heights,
        upsample.rect,
        event.data.rect,
        event.data.skirtHeight,
        decodeOptions,
      );
      if (bytes > 0) {
        // Fetched again: its bytes count (none without a fetch, as the
        // ellipsoid's).
        asset.timing = {
          format: "quantized-mesh",
          networkMs: decodeStart - start,
          bytes,
          decodeMs: performance.now() - decodeStart,
          images: {},
        };
      }
      self.postMessage({ id, ok: true, result: { asset, info } }, transfer);
      return;
    }
    if (type === "terrain") {
      const start = performance.now();
      const buffer = await terrainBytes(event.data.body, event.data.url);
      const decodeStart = performance.now();
      const { asset, info, transfer } = decodeQuantizedMesh(
        buffer,
        event.data.rect,
        event.data.skirtHeight,
        decodeOptions,
      );
      const parent = event.data.refit;
      if (parent && info.heights) {
        // The parent's heights came over from the page: the deviation
        // costs the page nothing (`deviationFromParent` keeps its caps).
        info.deviation = deviationFromParent(
          info.heights,
          parent.heights,
          parent.qx,
          parent.qy,
        );
      }
      asset.timing = {
        format: "quantized-mesh",
        networkMs: decodeStart - start,
        bytes: buffer.byteLength,
        decodeMs: performance.now() - decodeStart,
        images: {},
      };
      self.postMessage({ id, ok: true, result: { asset, info } }, transfer);
      return;
    }
    if (type === "terrainDeviation") {
      // A terrain tile's deviation from its parent's mesh, for a pair the
      // decode didn't measure (`TerrainSource`'s refit jobs).
      const d = event.data as unknown as {
        child: TerrainHeights;
        parent: TerrainHeights;
        qx: number;
        qy: number;
      };
      self.postMessage({
        id,
        ok: true,
        result: deviationFromParent(d.child, d.parent, d.qx, d.qy),
      });
      return;
    }
    if (type === TERRAIN_LOCATE_JOB) {
      // Each point's finest loaded terrain tile (`TerrainSource.sampleJob`).
      const location = locateTiles(
        event.data as unknown as TerrainLocatePayload,
      );
      self.postMessage(
        { id, ok: true, result: location },
        terrainLocateTransfer(location),
      );
      return;
    }
    if (type === TERRAIN_STITCH_JOB) {
      // Watertight terrain seams (streaming/tileSeams.ts): each stitch from
      // the few vertices it joins.
      const stitched = runStitchJob(event.data as unknown as StitchPayload);
      self.postMessage(
        { id, ok: true, result: stitched },
        stitchTransfer(stitched),
      );
      return;
    }
    if (type === TERRAIN_SAMPLE_JOB) {
      // Terrain heights and gradients at many points
      // (`TerrainSource.sampleJob`): the styling runtime's terrain inputs.
      const samples = sampleTerrain(
        event.data as unknown as TerrainSamplePayload,
      );
      self.postMessage(
        { id, ok: true, result: samples },
        terrainSampleTransfer(samples),
      );
      return;
    }
    if (type === FILL_TRIANGULATE_JOB) {
      // Polygons' triangles on the ellipsoid (vector/fills.ts): the vector
      // path's fills, earcut behind one function.
      const result = triangulateFills(event.data as unknown as FillJobPayload);
      self.postMessage({ id, ok: true, result }, fillJobTransfer(result));
      return;
    }
    if (type === "starMapFetch") {
      // A star map's six faces, as their files (the network half of
      // `Engine.setStarMap`; "starMapDecode" is the CPU half).
      const faces = await Promise.all(
        (event.data.urls ?? []).map(async (url) => {
          const response = await request(url, "asset");
          requireOk(response, "star map");
          return response.arrayBuffer();
        }),
      );
      self.postMessage({ id, ok: true, result: { faces } }, faces);
      return;
    }
    if (type === "starMapDecode") {
      // The stars read out of a star map (atmosphere/stars.ts): about a
      // second of work, here rather than on the page.
      const faces: StarMapFace[] = await Promise.all(
        (event.data.faces ?? []).map(async (file) => {
          const bitmap = await createImageBitmap(new Blob([file]), {
            colorSpaceConversion: "none",
            premultiplyAlpha: "none",
          });
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext("2d")!;
          context.drawImage(bitmap, 0, 0);
          return {
            data: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
            width: bitmap.width,
          };
        }),
      );
      const field = withStarCells(extractStars(faces));
      self.postMessage(
        { id, ok: true, result: field },
        starFieldBuffers(field),
      );
      return;
    }
    if (type === "glareKernel") {
      // A pupil's spikes (render/post/glareKernel.ts): computed once, here.
      const image = kernelImage(
        computeKernel(event.data.aperture!, event.data.size!),
      );
      self.postMessage({ id, ok: true, result: image }, [
        ...image.levels.map((level) => level.buffer as ArrayBuffer),
        image.radii.buffer as ArrayBuffer,
      ]);
      return;
    }
    if (type === "skyPackFetch") {
      // A sky data pack (atmosphere/skyPack.ts): its manifest checked and
      // its two files read here through the job's data provider on the page
      // (workerData.ts); "skyPackDecode" reads them.
      const fetched = await fetchSkyPack(
        workerDataProvider(id),
        controller.signal,
        event.data.manifest,
      );
      self.postMessage({ id, ok: true, result: fetched }, [
        fetched.points,
        fetched.background,
      ]);
      return;
    }
    if (type === "skyPackDecode") {
      const loaded = decodeSkyPack(event.data.fetched!);
      const result = { ...loaded, field: withStarCells(loaded.field) };
      self.postMessage(
        { id, ok: true, result },
        starFieldBuffers(result.field),
      );
      return;
    }
    if (type === "image") {
      // An imagery tile, decoded here (createImageBitmap), off the main
      // thread: fetched here, or its bytes from a provider that fetched it
      // itself (`ImageryProvider.fetchTile`).
      const start = performance.now();
      let blob: Blob;
      if (event.data.body instanceof Blob) {
        blob = event.data.body;
      } else {
        const response = await request(event.data.url, "imagery");
        requireOk(response, "imagery tile");
        blob = await response.blob();
      }
      if (blob.size === 0) {
        // No imagery here (Bing answers missing tiles with an empty body).
        self.postMessage({ id, ok: true, result: { empty: true, bytes: 0 } });
        return;
      }
      const decodeStart = performance.now();
      // Its stated size is checked before the decoder sizes its pixels
      // from it (`contentLimits.ts`).
      checkImage(new Uint8Array(await blob.arrayBuffer()), new ContentBudget());
      const bitmap = await createImageBitmap(blob, {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none",
      });
      self.postMessage(
        {
          id,
          ok: true,
          result: {
            bitmap,
            bytes: blob.size,
            networkMs: decodeStart - start,
            decodeMs: performance.now() - decodeStart,
          },
        },
        [bitmap],
      );
      return;
    }
    if (type !== "gltf") {
      throw new Error(`Unknown request type "${type}"`);
    }
    const { asset, transfer } = await parseGltf(
      event.data.url,
      event.data.textureTarget,
      (url, signal, parent) =>
        workerFetch(url, {
          kind: "content",
          scope: id,
          signal: signal ?? controller.signal,
          ...(parent !== undefined ? { parent } : {}),
        }),
      controller.signal,
    );
    self.postMessage({ id, ok: true, result: asset }, transfer);
  } catch (error) {
    // What failed, as data (CS-145): a request's `FetchError` keeps its
    // kind and status; any other error is a decode. None for a cancel.
    self.postMessage(failedReply(id, error));
  } finally {
    controllers.delete(id);
  }
};
