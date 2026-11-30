// The `gltf` kind (CS-556): one glTF or GLB file through the content-source
// seam. `Engine.open` picks it by URL or media type; it decodes on the pool
// with the parser 3D Tiles content uses (its decoder runs here in process,
// over the fixture's files); the model sink uploads it and places its draws
// once per item; and its `EXT_mesh_features` features carry stable IDs that
// a pick's slot resolves to (CS-815).
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Draco and KTX2's WebAssembly decoders don't load in Node; the fixture needs neither.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));
import {
  Credential,
  FetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import type { ResourceRef } from "../packages/core/src/io/requestPath.ts";
import {
  settleWorkerFetch,
  WorkerFetchServer,
  workerFetch,
  type WorkerFetchReply,
} from "../packages/core/src/io/workerFetch.ts";
import { DECODER_LOAD } from "../packages/core/src/io/workerDecoders.ts";
import { isInlet } from "../packages/core/src/boundary/copyIn.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import decodeGltf from "../packages/core/src/gltf/gltfDecoder.ts";
import { acceptsGltf } from "../packages/core/src/gltf/gltfKind.ts";
import {
  GLTF_DECODER_MODULE,
  GLTF_JOB,
  GLTF_KIND,
  GLTF_KIND_MODULE,
} from "../packages/core/src/gltf/modules.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { contentModelPlacer } from "../packages/core/src/scene/contentModels.ts";
import { modelUsage } from "../packages/core/src/scene/gltfModel.ts";
import {
  ContentName,
  namespaceOf,
  type StableId,
  type StableKey,
} from "../packages/core/src/scene/identity.ts";
import { Ellipsoid, fromDegrees } from "../packages/core/src/math/ellipsoid.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import { eastNorthUpToFixedFrame } from "../packages/core/src/math/transforms.ts";
import * as v3 from "../packages/core/src/math/vec3.ts";
import { invalidation } from "../packages/core/src/source/admit.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import type {
  ContentWorld,
  SourceContent,
} from "../packages/core/src/source/content.ts";
import { SourceRuntime } from "../packages/core/src/source/runtime.ts";
import type {
  AssetRef,
  ResolvedAsset,
  SourceHost,
} from "../packages/core/src/source/types.ts";
import type { OutsideSource } from "./fixtures/sources/outsideModelKind.ts";
import { fakeEngine } from "./fakeGpu.ts";

const DIR = new URL(
  "fixtures/1x/Models/glTF-2.0/BuildingsMetadata/glTF/",
  import.meta.url,
);
const MODEL = "https://data.test/buildings/buildings.gltf";
/** A kind from outside the engine that names the glTF decoder's job type. */
const OUTSIDE = new URL(
  "./fixtures/sources/outsideModelKind.ts",
  import.meta.url,
).href;

/**
 * How a test changes the fixture: as it is; with its `id` property named
 * the features' ID (`semantic: "ID"`); with its implicit feature-ID set
 * first, so the attribute set the parser draws by is set 1; or with
 * feature IDs and no property table.
 */
type Variant = "plain" | "named" | "implicitFirst" | "noTable";

/** The fixture's glTF JSON, changed as `variant` says. */
function gltfJson(variant: Variant): string {
  const json = JSON.parse(
    readFileSync(new URL("buildings-metadata.gltf", DIR), "utf8"),
  );
  const ids = json.meshes[0].primitives[0].extensions.EXT_mesh_features;
  if (variant === "named") {
    json.extensions.EXT_structural_metadata.schema.classes.building.properties.id.semantic =
      "ID";
  } else if (variant === "implicitFirst") {
    ids.featureIds.reverse();
  } else if (variant === "noTable") {
    for (const set of ids.featureIds) {
      delete set.propertyTable;
    }
    delete json.extensions.EXT_structural_metadata;
    json.extensionsUsed = json.extensionsUsed.filter(
      (name: string) => name !== "EXT_structural_metadata",
    );
  }
  return JSON.stringify(json);
}

/** Serves the fixture: the model's JSON and its buffer; 404 for anything else. */
function serve(variant: Variant) {
  const requested: string[] = [];
  const fetch = (url: string): Promise<Response> => {
    requested.push(url);
    if (url === MODEL) {
      return Promise.resolve(new Response(gltfJson(variant)));
    }
    if (url === new URL("buffer.bin", MODEL).href) {
      return Promise.resolve(
        new Response(readFileSync(new URL("buffer.bin", DIR))),
      );
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  };
  return { fetch, requested };
}

/**
 * A runtime over a pool whose one worker runs each job's decoder here (the
 * `gltf:file` decoder, as the content worker runs it), and the engine's
 * model placer.
 */
function runtimeOver(
  engine: Engine,
  variant: Variant = "plain",
  /** Serve each job's requests as the pool does: on the page, under the job's resource (CS-1626). */
  relay = false,
) {
  const { fetch, requested } = serve(variant);
  const posted: { type: string; payload: Record<string, unknown> }[] = [];
  const reports: string[] = [];
  const jobs: Jobs = new Jobs({
    size: 1,
    post: (_worker, message) => {
      const { id, type, ...payload } = message as {
        id: number;
        type: string;
      } & Record<string, unknown>;
      posted.push({ type, payload });
      // The pool keeps a job's resource on the page: the worker gets the rest.
      const { resource, ...job } = payload;
      let decodeFetch: typeof fetch = fetch;
      if (relay) {
        const server = new WorkerFetchServer({
          postMessage: (reply: WorkerFetchReply) => settleWorkerFetch(reply),
        });
        server.open(id, resource as ResourceRef | undefined);
        vi.stubGlobal("postMessage", (m: unknown) => server.serve(m as never));
        decodeFetch = (url) => workerFetch(url, { kind: "content", scope: id });
      }
      void Promise.resolve(
        type === GLTF_JOB
          ? decodeGltf(job, {
              signal: new AbortController().signal,
              fetch: decodeFetch,
            })
          : Promise.reject(new Error(`no decoder for ${type}`)),
      ).then(
        (r) => jobs.reply({ id, ok: true, result: r.result }),
        (e: Error) => jobs.reply({ id, ok: false, error: e.message }),
      );
    },
  });
  jobs.phased = false;
  const loaded: string[] = [];
  const rt = SourceRuntime.make({
    pool: {
      jobs,
      submit: (spec) => jobs.submit(spec),
      loadDecoder: (type, url) => loaded.push(`${type} ${String(url)}`),
    },
    fetch: () => FetchProvider.default,
    clock: () => ({
      seconds: 0,
      epoch: "1970-01-01T00:00:00Z",
      timeScale: "UTC",
      wallSeconds: 0,
      stepped: false,
    }),
    load: (href) =>
      href === GLTF_KIND_MODULE
        ? import("../packages/core/src/gltf/gltfKind.ts")
        : href === OUTSIDE
          ? import("./fixtures/sources/outsideModelKind.ts")
          : Promise.reject(new Error("unknown kind")),
    models: contentModelPlacer({ clamping: engine.clamping }),
    textureTarget: () => "bc7",
    report: (message) => reports.push(message),
  });
  rt.registerKind({ id: GLTF_KIND, module: GLTF_KIND_MODULE });
  rt.registerKind({ id: "outside-model", module: OUTSIDE });
  return { rt, jobs, posted, loaded, reports, requested };
}

/** Ticks until its source settles its model (or fails), at most `max` ticks. */
async function load(rt: SourceRuntime, content: SourceContent, max = 6) {
  for (let i = 0; i < max && content.drawCount === 0; i++) {
    rt.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Every slot of `world` that `content`'s draws hold, with what it resolves to. */
function slotsOf(world: World) {
  const out: {
    slot: number;
    id: StableId;
    key: StableKey;
    feature?: StableId;
  }[] = [];
  for (let slot = 1; slot < 4096; slot++) {
    const found = world.identities.slot(slot);
    if (found) {
      out.push({
        slot,
        id: found.id,
        key: found.key,
        ...(found.feature !== undefined && { feature: found.feature }),
      });
    }
  }
  return out;
}

/** A content's first draw, by the handle its source holds. */
const FIRST_DRAW = { index: 1, generation: 0, name: undefined };

const asset = (url: string, more: Partial<ResolvedAsset> = {}) =>
  ({ url: new URL(url), credits: [], ...more }) as ResolvedAsset;

describe("the gltf kind's claim", () => {
  it("claims a glTF or GLB file by its kind, media type or URL, and nothing else", () => {
    expect(acceptsGltf(asset("https://a.test/m.glb"))).toBe(true);
    expect(acceptsGltf(asset("https://a.test/m.GLTF?v=2"))).toBe(true);
    expect(
      acceptsGltf(
        asset("https://a.test/model", { mediaType: "model/gltf-binary" }),
      ),
    ).toBe(true);
    expect(
      acceptsGltf(asset("https://a.test/model", { kind: GLTF_KIND })),
    ).toBe(true);
    expect(acceptsGltf(asset("https://a.test/tileset.json"))).toBe(false);
    expect(acceptsGltf(asset("https://a.test/m.b3dm"))).toBe(false);
    expect(acceptsGltf(asset("https://a.test/m.glb", { kind: "other" }))).toBe(
      false,
    );
  });
});

describe("the gltf:file decoder", () => {
  it("parses a file with the parser 3D Tiles content uses, through the page's fetch", async () => {
    const { fetch, requested } = serve("plain");
    const { result, transfer } = await decodeGltf(
      { url: MODEL, textureTarget: "rgba8" },
      { signal: new AbortController().signal, fetch },
    );
    const parsed = result as GltfAsset;
    expect(parsed.meshes).toHaveLength(1);
    expect(parsed.meshes[0]!.featureSets).toHaveLength(2);
    expect(parsed.featureTables[0]!.count).toBe(10);
    expect(transfer?.length).toBeGreaterThan(0);
    expect(requested).toEqual([MODEL, new URL("buffer.bin", MODEL).href]);
  });

  it("refuses a payload without a url or a transcode path, and a worker with no page", async () => {
    const { fetch } = serve("plain");
    const signal = new AbortController().signal;
    await expect(
      decodeGltf({ textureTarget: "rgba8" }, { signal, fetch }),
    ).rejects.toThrow(/url is a non-empty string/);
    await expect(
      decodeGltf({ url: MODEL, textureTarget: "dxt1" }, { signal, fetch }),
    ).rejects.toThrow(/transcode paths/);
    await expect(
      decodeGltf({ url: MODEL, textureTarget: "rgba8" }, { signal }),
    ).rejects.toThrow(/no page/);
  });
});

describe("a glTF file through the seam", () => {
  let engine: Engine;
  let world: World;
  beforeEach(async () => {
    engine = await fakeEngine();
    world = engine.createWorld();
  });
  afterEach(() => engine.destroy());

  /** A resolver for `url` with a key in its query and a header credential: canaries (CS-1626). */
  const keyed = (url: string) => ({
    id: "keyed",
    accepts: (ref: AssetRef) => "url" in ref && String(ref.url) === url,
    resolve: async (ref: AssetRef): Promise<ResolvedAsset> => ({
      url: new URL(
        `${String("url" in ref ? ref.url : "")}?key=canary-key-3d7a`,
      ),
      credentials: new Credential({
        headers: { "X-Canary": "canary-header-9b21" },
      }),
      credits: [],
    }),
  });

  /** Serves the fixture through a recording transport. */
  function recordingTransport() {
    const sent: { url: string; headers: Record<string, string> }[] = [];
    const transport: FetchTransport = async (url, init) => {
      sent.push({
        url,
        headers: { ...(init?.headers as Record<string, string> | undefined) },
      });
      const path = url.split("?")[0]!;
      if (path === MODEL) {
        return new Response(gltfJson("plain"));
      }
      if (path === new URL("buffer.bin", MODEL).href) {
        return new Response(readFileSync(new URL("buffer.bin", DIR)));
      }
      return new Response(null, { status: 404 });
    };
    FetchProvider.default = new FetchProvider({ transport });
    return sent;
  }

  it("opened through a resolver with a key and a credential: the page sends both to its origin, and the worker holds neither (CS-1626)", async () => {
    const { rt, posted } = runtimeOver(engine, "plain", true);
    const sent = recordingTransport();
    rt.addResolver(keyed(MODEL));
    try {
      const content = await rt.open({ url: MODEL }, { name: "city:keyed" });
      content.addItem(
        world as unknown as ContentWorld,
        { key: "keyed" },
        {},
        () => {},
      );
      await load(rt, content);
      await content.ready;
      expect(content.drawCount).toBe(1);
      // The model and its buffer: the key is inherited on the model's
      // origin, and the credential's header goes there.
      expect(sent.map((s) => s.url.split("?")[0])).toEqual([
        MODEL,
        new URL("buffer.bin", MODEL).href,
      ]);
      for (const s of sent) {
        expect(new URL(s.url).searchParams.get("key")).toBe("canary-key-3d7a");
        expect(s.headers["X-Canary"]).toBe("canary-header-9b21");
      }
      // The job's message holds the own address, and the resource that stays
      // on the page.
      const { resource, ...message } = posted[0]!.payload;
      expect(message.url).toBe(MODEL);
      expect(JSON.stringify(message)).not.toContain("canary");
      expect(resource).toMatchObject({ address: MODEL });
      content.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("SourceHost.fetch is bound to the content's scope: its key and credential go to the root's origin, never another", async () => {
    const { rt } = runtimeOver(engine);
    const sent = recordingTransport();
    rt.addResolver(keyed("https://data.test/a.outside"));
    const content = await rt.open({ url: "https://data.test/a.outside" });
    content.addItem(
      world as unknown as ContentWorld,
      { key: "outside" },
      {},
      () => {},
    );
    const host = (content.contentSource as unknown as OutsideSource).host;
    await host.fetch("https://data.test/a.outside");
    await host.fetch("version", { kind: "endpoint" });
    await host.fetch("https://other.test/x");
    const [root, version, other] = sent;
    for (const s of [root!, version!]) {
      expect(s.headers["X-Canary"]).toBe("canary-header-9b21");
    }
    expect(new URL(root!.url).searchParams.get("key")).toBe("canary-key-3d7a");
    expect(version!.url.startsWith("https://data.test/version")).toBe(true);
    expect(new URL(version!.url).searchParams.get("key")).toBe(
      "canary-key-3d7a",
    );
    expect(other!.headers["X-Canary"]).toBeUndefined();
    expect(other!.url).toBe("https://other.test/x");
    content.destroy();
    // Released with its content: a later request stops.
    await expect(host.fetch("version")).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("is the engine's own kind: Engine.open picks it, and no other module takes its ID", async () => {
    expect(engine.sources.kinds.ids).toContain(GLTF_KIND);
    const content = await engine.open({ url: "https://data.test/a/m.glb" });
    expect(content.kind).toBe(GLTF_KIND);
    expect(engine.scene.workers.hasDecoder(GLTF_JOB)).toBe(true);
    expect(() =>
      engine.sources.registerKind({
        id: GLTF_KIND,
        module: "https://elsewhere.test/gltf.js",
      }),
    ).toThrow(/another module/);
    expect(() =>
      engine.scene.workers.loadDecoder(GLTF_JOB, "https://elsewhere.test/d.js"),
    ).toThrow(/another module/);
    content.destroy();
  });

  it("decodes on the pool, places its draws once per item, and frees its upload when closed", async () => {
    const { rt, posted, loaded } = runtimeOver(engine);
    const content = await rt.open({ url: MODEL }, { name: "city:buildings" });
    expect(loaded).toEqual([`${GLTF_JOB} ${GLTF_DECODER_MODULE}`]);
    const item = content.addItem(
      world as unknown as ContentWorld,
      { key: "buildings" },
      {},
      () => {},
    );
    await load(rt, content);
    await content.ready;
    // One job, of its decoder's type, with the engine's transcode path, and
    // the content's resource, which the pool keeps on the page (CS-1626).
    expect(posted).toEqual([
      {
        type: GLTF_JOB,
        payload: {
          url: MODEL,
          textureTarget: "bc7",
          resource: expect.objectContaining({ address: MODEL }),
        },
      },
    ]);
    expect(content.drawCount).toBe(1);
    expect(content.placedDraws(FIRST_DRAW).get(item)).toBeDefined();
    // Its budget holds the upload's bytes.
    // The budget holds the upload's measured bytes, settled by the engine.
    expect(rt.budget.resident).toBeGreaterThan(0);
    expect(rt.budget.resident).toBe(modelUsage(world)[0]!.bytes);
    expect(modelUsage(world)).toHaveLength(1);
    // A second item draws it again: two draws in the world, one upload.
    content.addItem(
      world as unknown as ContentWorld,
      { key: "buildings-2" },
      {},
      () => {},
    );
    const items = new Set(
      slotsOf(world).map((s) => (s.key as { item: string }).item),
    );
    expect(items).toEqual(new Set(["buildings", "buildings-2"]));
    expect(modelUsage(world)).toHaveLength(1);
    content.destroy();
    expect(slotsOf(world)).toEqual([]);
    expect(modelUsage(world)).toEqual([]);
  });

  it("gives its EXT_mesh_features features stable IDs, which a pick's slot resolves to", async () => {
    const ids = async (variant: Variant) => {
      const { rt } = runtimeOver(engine, variant);
      const content = await rt.open({ url: MODEL }, { name: "city:buildings" });
      content.addItem(
        world as unknown as ContentWorld,
        { key: "buildings" },
        {},
        () => {},
      );
      await load(rt, content);
      const slots = slotsOf(world);
      content.destroy();
      return { slots, content };
    };
    const { slots } = await ids("plain");
    // Ten features from the identity set, each its own instance ID: the
    // draw's node and primitive in the content's name, and its feature.
    expect(slots).toHaveLength(10);
    const namespace = namespaceOf(ContentName.declared("city:buildings"));
    slots.forEach((s, feature) => {
      const key = {
        kind: "content",
        item: "buildings",
        source: "city:buildings",
        content: "model/n1/p0",
        set: 0,
        feature,
      } as const;
      expect(s.key).toEqual(key);
      expect(s.id).toBe(namespace.instanceId(key));
    });
    // The same file opened again under its name gives the same IDs.
    expect((await ids("plain")).slots.map((s) => s.id)).toEqual(
      slots.map((s) => s.id),
    );
    // Named by its property table's ID property: each feature's feature ID
    // is its name in the content's namespace, as the content says.
    const named = await ids("named");
    expect(named.slots).toHaveLength(10);
    for (const s of named.slots) {
      expect(s.key.kind).toBe("named");
      const name = (s.key as { name: string }).name;
      expect(s.feature).toBe(named.content.featureId(name));
    }
  });

  it("keys features by the primitive's identity set, carrying every set, as loadModel does", async () => {
    // The implicit set first: the parser draws by the attribute set, set 1.
    const { rt } = runtimeOver(engine, "implicitFirst");
    const content = await rt.open({ url: MODEL }, { name: "city:buildings" });
    content.addItem(
      world as unknown as ContentWorld,
      { key: "buildings" },
      {},
      () => {},
    );
    await load(rt, content);
    const slots = slotsOf(world);
    expect(slots).toHaveLength(10);
    const namespace = namespaceOf(ContentName.declared("city:buildings"));
    slots.forEach((s, feature) => {
      const key = {
        kind: "content",
        item: "buildings",
        source: "city:buildings",
        content: "model/n1/p0",
        set: 1,
        feature,
      } as const;
      expect(s.key).toEqual(key);
      expect(s.id).toBe(namespace.instanceId(key));
    });
    content.destroy();
    // Feature IDs with no property table: its features still have IDs, one
    // each, from the mesh's feature-ID attribute.
    const bare = runtimeOver(engine, "noTable");
    const plain = await bare.rt.open({ url: MODEL }, { name: "city:bare" });
    plain.addItem(
      world as unknown as ContentWorld,
      { key: "bare" },
      {},
      () => {},
    );
    await load(bare.rt, plain);
    expect(slotsOf(world).map((s) => s.key)).toEqual(
      Array.from({ length: 10 }, (_, feature) => ({
        kind: "content",
        item: "bare",
        source: "city:bare",
        content: "model/n1/p0",
        set: 0,
        feature,
      })),
    );
    plain.destroy();
  });

  it("gives an outside kind's source a sink that takes nothing, and takes only an asset the engine's decoder made, once", async () => {
    const { rt } = runtimeOver(engine);
    // An outside kind: its put is refused, whatever it hands over.
    const outside = await rt.open({ url: "https://data.test/a.outside" });
    outside.addItem(
      world as unknown as ContentWorld,
      { key: "outside" },
      {},
      () => {},
    );
    const outsideHost = (outside.contentSource as unknown as OutsideSource)
      .host;
    expect(() =>
      outsideHost.sinks.models.put({ key: "m", asset: {} as GltfAsset }),
    ).toThrow(/engine's own kinds' assets only/);
    // The engine's kind: a hand-made asset is refused.
    const content = await rt.open({ url: MODEL });
    content.addItem(
      world as unknown as ContentWorld,
      { key: "buildings" },
      {},
      () => {},
    );
    const host = (content.contentSource as unknown as { host: SourceHost })
      .host;
    // An engine kind's sink is a trust-boundary inlet (CS-1188).
    expect(isInlet(host.sinks.models.put)).toBe(true);
    expect(isInlet(host.sinks.models.remove)).toBe(true);
    const forged = await decodeGltf(
      { url: MODEL, textureTarget: "rgba8" },
      { signal: new AbortController().signal, fetch: serve("plain").fetch },
    );
    expect(() =>
      host.sinks.models.put({ key: "m", asset: forged.result as GltfAsset }),
    ).toThrow("ModelSink.put: batch.asset has the wrong type.");
    expect(modelUsage(world)).toEqual([]);
    // What its decoder made is taken once: a second put of it is refused.
    let made: GltfAsset | undefined;
    const job = host.jobs.submit<GltfAsset, void>({
      type: GLTF_JOB,
      payload: { url: MODEL, textureTarget: "rgba8" },
      apply: (asset) => {
        made = asset;
        host.sinks.models.put({ key: "m", asset });
      },
    });
    await job.promise;
    expect(modelUsage(world)).toHaveLength(1);
    expect(() => host.sinks.models.put({ key: "m2", asset: made! })).toThrow(
      "ModelSink.put: batch.asset has the wrong type.",
    );
    content.destroy();
    outside.destroy();
  });

  it("reads a batch's matrix once, into its own copy", async () => {
    const { rt } = runtimeOver(engine);
    const content = await rt.open({ url: MODEL });
    content.addItem(
      world as unknown as ContentWorld,
      { key: "buildings" },
      {},
      () => {},
    );
    const host = (content.contentSource as unknown as { host: SourceHost })
      .host;
    // Each element counted however it is read (a [[Get]] or a descriptor):
    // finite the first time, NaN after.
    const reads = new Map<PropertyKey, number>();
    const values = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 500, 1];
    const read = (property: PropertyKey, value: unknown) => {
      const n = (reads.get(property) ?? 0) + 1;
      reads.set(property, n);
      return typeof value === "number" && property !== "length" && n > 1
        ? Number.NaN
        : value;
    };
    const matrix = new Proxy(values, {
      get(target, property, receiver) {
        return read(property, Reflect.get(target, property, receiver));
      },
      getOwnPropertyDescriptor(target, property) {
        const d = Reflect.getOwnPropertyDescriptor(target, property);
        return d && "value" in d ? { ...d, value: read(property, d.value) } : d;
      },
    });
    const job = host.jobs.submit<GltfAsset, void>({
      type: GLTF_JOB,
      payload: { url: MODEL, textureTarget: "rgba8" },
      apply: (asset) => host.sinks.models.put({ key: "m", asset, matrix }),
    });
    await job.promise;
    for (let i = 0; i < 16; i++) {
      expect(reads.get(String(i))).toBe(1);
    }
    const drawn = content.drawSink.drawMatrix(FIRST_DRAW)!;
    expect([...drawn].every(Number.isFinite)).toBe(true);
    content.destroy();
  });

  it("keeps its decoder's job type when an outside kind naming it opens first", async () => {
    engine.sources.registerKind({ id: "outside-model", module: OUTSIDE });
    await expect(
      engine.open({ url: "https://data.test/first.outside" }),
    ).rejects.toThrow(/"gltf:file" is loaded from another module already/);
    const content = await engine.open({ url: "https://data.test/a/m.glb" });
    expect(content.kind).toBe(GLTF_KIND);
    content.destroy();
  });

  it("opens through Engine.open and draws through World.add, decoding on the engine's own pool", async () => {
    // A content worker in process: it runs the decoders the pool loads,
    // as io/worker.ts does, over the fixture's files.
    const { fetch } = serve("plain");
    const loads: string[] = [];
    const payloads: Record<string, unknown>[] = [];
    const real = globalThis.Worker;
    class InProcessWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror: unknown = null;
      postMessage(
        message: { id: number; type: string } & Record<string, unknown>,
      ) {
        if (message.type === DECODER_LOAD) {
          loads.push(`${String(message.jobType)} ${String(message.url)}`);
          return;
        }
        if (message.type !== GLTF_JOB) {
          return;
        }
        const { id, ...rest } = message;
        const payload: Record<string, unknown> = { ...rest };
        delete payload.type;
        payloads.push(payload);
        void Promise.resolve(
          decodeGltf(payload, {
            signal: new AbortController().signal,
            fetch,
          }),
        ).then(
          (r) => this.onmessage?.({ data: { id, ok: true, result: r.result } }),
          (e: Error) =>
            this.onmessage?.({ data: { id, ok: false, error: e.message } }),
        );
      }
      terminate(): void {}
      addEventListener(): void {}
      removeEventListener(): void {}
    }
    globalThis.Worker = InProcessWorker as unknown as typeof Worker;
    try {
      // An engine whose pool starts its workers from this class.
      engine.destroy();
      engine = await fakeEngine();
      world = engine.createWorld();
      engine.addView({ target: new OffscreenTarget(64, 48), world });
      const content = await engine.open(
        { url: MODEL },
        { name: "city:buildings" },
      );
      const item = world.add(content);
      for (let i = 0; i < 6 && content.drawCount === 0; i++) {
        engine.sources.tick();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await content.ready;
      // Its decoder, loaded by its reserved URL; its job, with the engine's
      // device's transcode path.
      expect(loads).toContain(`${GLTF_JOB} ${GLTF_DECODER_MODULE}`);
      expect(payloads).toEqual([
        { url: MODEL, textureTarget: engine.ctx.paths.textureTranscode },
      ]);
      expect(content.drawCount).toBe(1);
      const namespace = namespaceOf(ContentName.declared("city:buildings"));
      const slots = slotsOf(world);
      expect(slots).toHaveLength(10);
      expect(slots[3]!.id).toBe(
        namespace.instanceId({
          kind: "content",
          item: item.key,
          source: "city:buildings",
          content: "model/n1/p0",
          set: 0,
          feature: 3,
        }),
      );
      expect(engine.sources.budget.resident).toBe(modelUsage(world)[0]!.bytes);
      content.destroy();
      expect(modelUsage(world)).toEqual([]);
    } finally {
      globalThis.Worker = real;
    }
  });

  it("places it where its options say, and refuses options it doesn't take", async () => {
    const { rt } = runtimeOver(engine);
    const drawn = async (options?: Record<string, never> | object) => {
      const content = await rt.open({
        url: MODEL,
        ...(options ? { options: options as never } : {}),
      });
      content.addItem(
        world as unknown as ContentWorld,
        { key: `m${rt.contents.length}` },
        {},
        () => {},
      );
      await load(rt, content);
      return content.drawSink.drawMatrix(FIRST_DRAW)!;
    };
    const none = await drawn();
    // At a place: east-north-up there, on WGS 84, over the file's own nodes.
    const e = Ellipsoid.WGS84;
    const enu = eastNorthUpToFixedFrame(
      e.cartographicToCartesian(fromDegrees(-75, 40, 10), v3.vec3()),
      e,
      m4.mat4(),
    );
    const at = await drawn({
      at: { longitude: -75, latitude: 40, height: 10 },
    });
    const expected = m4.multiply(m4.mat4(), enu, none);
    for (let i = 0; i < 16; i++) {
      expect(at[i]).toBeCloseTo(expected[i]!, 6);
    }
    // By a matrix: a translation 1 km up the z-axis moves it so.
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1000, 1];
    const moved = await drawn({ modelMatrix: matrix });
    expect(moved[14]! - none[14]!).toBeCloseTo(1000, 6);
    expect(moved[12]).toBeCloseTo(none[12]!, 6);
    await expect(
      rt.open({ url: MODEL, options: { modelMatrix: [1, 2, 3] } }),
    ).rejects.toThrow(/modelMatrix is 16 finite numbers/);
    await expect(
      rt.open({
        url: MODEL,
        options: { at: { longitude: 0, latitude: 0 }, modelMatrix: [] },
      }),
    ).rejects.toThrow(/not both/);
    await expect(
      rt.open({ url: MODEL, options: { scale: 2 } }),
    ).rejects.toThrow(/it has another/);
    await expect(
      rt.open({ url: MODEL, options: { axes: "y-up" } }),
    ).rejects.toThrow(/options.axes/);
  });

  it("reports a file that fails to load once, and rejects its ready", async () => {
    const { rt, reports } = runtimeOver(engine);
    const content = await rt.open({ url: "https://data.test/missing.glb" });
    content.addItem(
      world as unknown as ContentWorld,
      { key: "missing" },
      {},
      () => {},
    );
    await load(rt, content);
    await expect(content.ready).rejects.toThrow(/404/);
    rt.tick();
    rt.tick();
    expect(reports.filter((r) => r.includes("404"))).toHaveLength(1);
    expect(content.drawCount).toBe(0);
    expect(rt.budget.resident).toBe(0);
  });

  it("loads again after an invalidation, freeing what it held", async () => {
    const { rt, posted } = runtimeOver(engine);
    const content = await rt.open({ url: MODEL }, { name: "city:buildings" });
    content.addItem(
      world as unknown as ContentWorld,
      { key: "buildings" },
      {},
      () => {},
    );
    await load(rt, content);
    const before = slotsOf(world).map((s) => s.id);
    content.noteInvalidated(invalidation());
    rt.tick(); // drops it, and wants it again
    expect(content.drawCount).toBe(0);
    expect(modelUsage(world)).toEqual([]);
    await load(rt, content);
    expect(posted).toHaveLength(2);
    expect(modelUsage(world)).toHaveLength(1);
    expect(slotsOf(world).map((s) => s.id)).toEqual(before);
    content.destroy();
  });
});
