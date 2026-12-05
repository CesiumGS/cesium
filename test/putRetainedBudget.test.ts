// What a source's put retains is charged to the shared memory budget as the
// engine measures it (CS-1784, from CS-1406's answer A): each sink's put at
// its copy's bytes, in the boundary's one unit (CS-1512), released when it
// is removed or invalidated, and refused at the boundary when its copy
// doesn't fit beside what every source holds. `settle` charges only what the
// source holds itself, at most its want's bytes. Every count is in bytes.
import { describe, expect, it } from "vitest";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import {
  BoundaryRefusal,
  copyInCharged,
} from "../packages/core/src/boundary/copyIn.ts";
import { BudgetArbiter } from "../packages/core/src/source/budget.ts";
import {
  CUSTOM_ROWS,
  FEATURE_BATCH,
  INLETS,
  POINT_BATCH,
  RASTER_IMAGE,
} from "../packages/core/src/source/inlets.ts";
import {
  ContentName,
  namespaceOf,
} from "../packages/core/src/scene/identity.ts";
import type { ContentWorld } from "../packages/core/src/source/content.ts";
import {
  markDecoded,
  type ModelPlacer,
} from "../packages/core/src/source/models.ts";
import { SourceRuntime } from "../packages/core/src/source/runtime.ts";
import {
  ContentRows,
  retainedBytes,
} from "../packages/core/src/source/sinks.ts";
import type {
  CustomRows,
  FeatureBatch,
  ModelBatch,
  PointBatch,
  RasterImage,
  SourceHost,
} from "../packages/core/src/source/types.ts";
import type { SampleSource } from "./fixtures/sources/sampleKind.ts";

const SAMPLE = new URL("./fixtures/sources/sampleKind.ts", import.meta.url);
/** An outside test kind, registered here by a reserved URL as the engine's own, so its source gets a working model sink. */
const MODELS = "cesium:kinds/test-models";

/** A runtime over a fake pool, with a shared budget of `bytes` and `models` as its model placer. */
function runtime(bytes = 1024 * 1024, models?: ModelPlacer) {
  const jobs = new Jobs({ size: 1, post: () => {} });
  const reports: string[] = [];
  const rt = SourceRuntime.make({
    pool: {
      jobs,
      submit: (spec) => jobs.submit(spec),
      loadDecoder: () => {},
    },
    fetch: () => FetchProvider.default,
    clock: () => ({
      seconds: 0,
      epoch: "1970-01-01T00:00:00Z",
      timeScale: "UTC",
      wallSeconds: 0,
      stepped: false,
    }),
    budget: { bytes },
    report: (message) => reports.push(message),
    random: (out) => out.fill(7),
    load: (href) =>
      href === MODELS
        ? import("./fixtures/sources/outsideModelKind.ts")
        : import(href),
    ...(models ? { models } : {}),
  });
  rt.registerKind({ id: "sample", module: SAMPLE });
  rt.registerKind({ id: "outside-model", module: MODELS });
  return { rt, reports };
}

async function opened(bytes?: number) {
  const { rt, reports } = runtime(bytes);
  const content = await rt.open(
    { url: "https://data.test/city.sample" },
    { name: "tests:city" },
  );
  const host = (content.contentSource as unknown as SampleSource).host;
  return { rt, reports, content, host };
}

/** Two points, named: 4 + 18 + 48 + 4 = 74 bytes. */
const points = (key = "p1"): PointBatch => ({
  key, // 2 code units: 4 bytes
  crs: "EPSG:4978", // 9 code units: 18 bytes
  count: 2,
  positions: new Float64Array(6), // 48 bytes
  names: ["a", "b"], // 2 code units: 4 bytes
});
const POINTS_BYTES = 74;

/** One line of two vertices, with a string column: 140 bytes. */
const line = (): FeatureBatch => ({
  key: "f1", // 4 bytes
  geometry: "line", // 8 bytes
  crs: "EPSG:4978", // 18 bytes
  count: 1,
  positions: new Float64Array(6), // 48 bytes
  offsets: Uint32Array.of(0, 2), // 8 bytes
  text: ["Main"], // 8 bytes
  // Its name (4 code units: 8 bytes) and its values (2 code units: 4 bytes).
  properties: { kind: ["rd"] },
  credits: [{ html: "Sample data" }], // 11 code units: 22 bytes
  names: ["road-1"], // 6 code units: 12 bytes
});
// 4 + 8 + 18 + 48 + 8 + 8 + (8 + 4) + 22 + 12
const LINE_BYTES = 140;

/** A 2 × 2 RGBA image on a tile: 4 + 24 + 16 = 44 bytes. */
const image = (): RasterImage => ({
  key: "i1", // 4 bytes
  footprint: { scheme: "web-mercator", level: 0, x: 0, y: 0 }, // 24 bytes
  width: 2,
  height: 2,
  pixels: { format: "rgba8", data: new Uint8Array(16) }, // 16 bytes; the format is a literal, charged nothing
});
const IMAGE_BYTES = 44;

/** A render feature's rows: 4 + (14 + 12) = 30 bytes. */
const custom = (): CustomRows => ({
  key: "c1", // 4 bytes
  count: 3,
  columns: { opacity: new Float32Array(3) }, // its name 14 bytes, its values 12
});
const CUSTOM_BYTES = 30;

describe("a put is charged what the engine holds (CS-1784)", () => {
  it("measures each sink's put in the boundary's unit: the bytes its copy was charged", () => {
    const cases = [
      [points(), POINT_BATCH, INLETS.pointsPut, POINTS_BYTES],
      [line(), FEATURE_BATCH, INLETS.featuresPut, LINE_BYTES],
      [image(), RASTER_IMAGE, INLETS.imagesPut, IMAGE_BYTES],
      [custom(), CUSTOM_ROWS, INLETS.customPut, CUSTOM_BYTES],
    ] as const;
    for (const [batch, schema, spec, bytes] of cases) {
      const copied = copyInCharged<typeof batch>(
        schema,
        batch,
        spec.name,
        "batch",
        spec.outcome.bytes,
      );
      expect(copied.charged).toBe(bytes);
      expect(retainedBytes(copied.value)).toBe(bytes);
    }
  });

  it("charges every row sink's and the raster sink's put to its source's share, and gives it back at remove", async () => {
    const { rt, content, host } = await opened();
    const budget = rt.budget;
    const { sinks } = host;
    expect(budget.resident).toBe(0);
    sinks.points.put(points());
    expect(budget.resident).toBe(POINTS_BYTES); // 74 bytes
    sinks.features.put(line());
    sinks.images.put(image());
    sinks.custom("probe:rows").put(custom());
    const all = POINTS_BYTES + LINE_BYTES + IMAGE_BYTES + CUSTOM_BYTES; // 288 bytes
    expect(budget.resident).toBe(all);
    // Its source's share is the same charge, and so is the grant's view of it.
    expect(host.budget.resident).toBe(all);
    // A put in place of a key's content replaces its charge, never adds to it.
    sinks.points.put(points());
    expect(budget.resident).toBe(all);
    sinks.points.put({ ...points(), names: undefined });
    expect(budget.resident).toBe(all - 4); // its names were 4 bytes
    sinks.points.remove("p1");
    expect(budget.resident).toBe(all - POINTS_BYTES);
    sinks.features.remove("f1");
    sinks.images.remove("i1");
    sinks.custom("probe:rows").remove("c1");
    expect(budget.resident).toBe(0);
    expect(content.rows.keys().size).toBe(0);
  });

  it("gives a put's bytes back when an invalidation drops its key, and when its content is destroyed", async () => {
    const { rt, content, host } = await opened();
    const budget = rt.budget;
    host.sinks.points.put(points("p1"));
    host.sinks.points.put(points("p2"));
    expect(budget.resident).toBe(2 * POINTS_BYTES); // 148 bytes
    // Unphased, its apply phase runs at once.
    host.changed({ kind: "invalidate", keys: ["p1"] });
    expect(budget.resident).toBe(POINTS_BYTES);
    content.destroy();
    expect(budget.resident).toBe(0);
  });

  it("keeps a put's charge through `release`: what the sinks hold is the engine's to measure", async () => {
    const { rt, host } = await opened();
    host.budget.want({
      key: "p1",
      class: "now",
      benefit: 1,
      cost: { bytes: 100 },
      origin: "https://data.test",
    });
    expect(rt.budget.arbitrate()).toBe(1); // granted: 100 bytes reserved
    expect(rt.budget.inFlight("https://data.test")).toBe(1);
    host.sinks.points.put(points());
    host.budget.settle("p1", 0); // it holds nothing of its own
    expect(rt.budget.resident).toBe(POINTS_BYTES);
    expect(rt.budget.inFlight("https://data.test")).toBe(0);
    host.budget.release("p1");
    expect(rt.budget.resident).toBe(POINTS_BYTES); // the rows are still held
    host.sinks.points.remove("p1");
    expect(rt.budget.resident).toBe(0);
  });

  it("refuses at the boundary a put whose copy doesn't fit beside what every source holds, before it holds anything", async () => {
    // A budget of 100 bytes: one batch of 74 bytes fits, a second doesn't.
    const { rt, content, host } = await opened(100);
    host.sinks.points.put(points("p1"));
    expect(rt.budget.resident).toBe(POINTS_BYTES);
    let refusal: unknown;
    try {
      host.sinks.points.put(points("p2"));
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(BoundaryRefusal);
    expect((refusal as BoundaryRefusal).inlet).toBe("PointSink.put");
    // It says the shared budget is full, not that the batch passed its own bound.
    expect((refusal as BoundaryRefusal).rule).toBe("room");
    expect((refusal as BoundaryRefusal).message).toBe(
      "PointSink.put: batch doesn't fit the shared memory budget beside what every source holds.",
    );
    expect(content.rows.points.has("p2")).toBe(false);
    expect(rt.budget.resident).toBe(POINTS_BYTES);
    // Its key's earlier content counts while the copy is made: a put in its
    // place is refused too, and fits once the key is removed.
    expect(() => host.sinks.points.put(points("p1"))).toThrow(BoundaryRefusal);
    host.sinks.points.remove("p1");
    host.sinks.points.put(points("p2"));
    expect(rt.budget.resident).toBe(POINTS_BYTES);
    // Another source's put counts against the same budget.
    const other = await rt.open(
      { url: "https://data.test/other.sample" },
      { name: "tests:other" },
    );
    const otherHost = (other.contentSource as unknown as SampleSource).host;
    // 44 bytes beside 74: 118 bytes, past the budget of 100.
    expect(() => otherHost.sinks.images.put(image())).toThrow(BoundaryRefusal);
    expect(rt.budget.resident).toBe(POINTS_BYTES);
    expect(other.rows.images.size).toBe(0);
  });
});

describe("settle charges only what the source holds itself, at most its want (CS-1406 A)", () => {
  const want = (key: string, bytes: number) => ({
    key,
    class: "now" as const,
    benefit: 1,
    cost: { bytes },
    origin: "https://x.test",
  });

  it("caps a settle above its want's bytes at them, reported in fixed text", () => {
    const reports: string[] = [];
    const arbiter = new BudgetArbiter({ bytes: 1000 }, (m) => reports.push(m));
    const c = arbiter.client('"sample" content 3');
    c.want(want("over", 100));
    c.want(want("under", 100));
    expect(arbiter.arbitrate()).toBe(2);
    arbiter.takeGrant(c);
    c.settle("over", 500); // 400 bytes past its want
    c.settle("under", 40);
    expect(c.resident).toBe(140); // 100 bytes, capped, and 40
    expect(arbiter.resident).toBe(140);
    expect(reports).toEqual([
      'BudgetClient.settle: "sample" content 3 settled a key at more than its want asked; counted at the bytes its want asked.',
    ]);
    c.release("over");
    expect(arbiter.resident).toBe(40);
  });

  it("counts a settle with no size as 0, so what the source put is counted once (CS-1887 A)", () => {
    const arbiter = new BudgetArbiter({ bytes: 1000 });
    const c = arbiter.client();
    c.want(want("k", 300));
    arbiter.arbitrate();
    arbiter.takeGrant(c);
    arbiter.measure(c, "points", "k", 200); // it put rows the engine holds at 200
    c.settle("k"); // and says nothing of its own
    expect(c.resident).toBe(200);
    expect(arbiter.resident).toBe(200);
    expect(arbiter.room).toBe(800);
    c.release("k"); // release frees its own memory, not the rows it put (CS-1888 A)
    expect(arbiter.resident).toBe(200);
  });

  it("adds what the engine measures and what the source settles, and frees each its own way", () => {
    const arbiter = new BudgetArbiter({ bytes: 1000 });
    const c = arbiter.client();
    c.want(want("k", 300));
    arbiter.arbitrate();
    arbiter.takeGrant(c);
    arbiter.measure(c, "points", "k", 200); // the engine holds 200 bytes for it
    c.settle("k", 50); // and the source 50 of its own
    expect(arbiter.resident).toBe(250);
    expect(arbiter.room).toBe(750);
    c.release("k");
    expect(arbiter.resident).toBe(200);
    arbiter.measure(c, "points", "k", 0);
    expect(arbiter.resident).toBe(0);
    expect(() => arbiter.measure(c, "points", "k", Number.NaN)).toThrow(
      RangeError,
    );
    // A source's client gone frees what was measured for it, and takes no more.
    arbiter.measure(c, "images", "k", 64);
    arbiter.remove(c);
    expect(arbiter.resident).toBe(0);
    arbiter.measure(c, "images", "k", 64);
    expect(arbiter.resident).toBe(0);
  });
});

describe("a model's upload is charged its measured GPU bytes (CS-556, CS-1784)", () => {
  /** A world that takes content's items: the model sink needs one. */
  const world = {
    addMesh: () => ({ id: 1 }),
    addDraw: () => ({ index: 1, generation: 0 }),
    removeDraw: () => {},
    setVisible: () => {},
    setViewMask: () => {},
  } as unknown as ContentWorld;

  /** A source of an engine kind, through the runtime, over a placer whose uploads measure `bytes` each. */
  async function models(budget: number, bytes: number) {
    let placed = 0;
    let removed = 0;
    const placer: ModelPlacer = {
      place: () => {
        placed++;
        return { bytes, remove: () => void removed++ };
      },
    };
    const { rt, reports } = runtime(budget, placer);
    const content = await rt.open(
      { url: "https://x.test/m.outside" },
      { name: "tests:models" },
    );
    content.addItem(world, { key: content.id }, {}, () => {});
    const host = (content.contentSource as unknown as { host: SourceHost })
      .host;
    const batch = (key: string): ModelBatch => {
      const asset = {} as ModelBatch["asset"];
      markDecoded(asset);
      return { key, asset };
    };
    const want = (key: string) =>
      host.budget.want({
        key,
        class: "now",
        benefit: 1,
        cost: { bytes: 0 }, // its size isn't known until it's fetched
        origin: "https://x.test",
      });
    return {
      rt,
      reports,
      host,
      batch,
      want,
      counts: () => ({ placed, removed }),
    };
  }

  it("charges an upload's measured bytes, ends its key's grant, and frees them at remove", async () => {
    const { rt, host, batch, want } = await models(4096, 1000);
    want("m");
    expect(rt.budget.arbitrate()).toBe(1);
    expect(rt.budget.inFlight("https://x.test")).toBe(1);
    host.sinks.models.put(batch("m"));
    expect(rt.budget.resident).toBe(1000); // 1000 bytes, not its want's 0
    expect(host.budget.resident).toBe(1000);
    expect(rt.budget.inFlight("https://x.test")).toBe(0);
    host.sinks.models.remove("m");
    expect(rt.budget.resident).toBe(0);
  });

  it("leaves a new grant of a key in flight when its old model is removed", async () => {
    const { rt, host, batch, want } = await models(4096, 1000);
    host.sinks.models.put(batch("m"));
    // It reloads the key: a new grant, while the old model is held.
    want("m");
    expect(rt.budget.arbitrate()).toBe(1);
    expect(rt.budget.inFlight("https://x.test")).toBe(1);
    host.sinks.models.remove("m"); // the old one goes first
    expect(rt.budget.resident).toBe(0);
    expect(rt.budget.inFlight("https://x.test")).toBe(1); // still loading
    host.sinks.models.put(batch("m")); // the new one lands
    expect(rt.budget.inFlight("https://x.test")).toBe(0);
    expect(rt.budget.resident).toBe(1000);
  });

  it("takes back an upload that doesn't fit beside what every source holds, and refuses its put at the boundary", async () => {
    const { rt, host, batch, counts } = await models(1500, 1000);
    host.sinks.models.put(batch("a"));
    expect(rt.budget.resident).toBe(1000);
    let refusal: unknown;
    try {
      host.sinks.models.put(batch("b"));
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(BoundaryRefusal);
    expect((refusal as BoundaryRefusal).rule).toBe("room");
    expect((refusal as BoundaryRefusal).message).toBe(
      "ModelSink.put: batch doesn't fit the shared memory budget beside what every source holds.",
    );
    expect(counts()).toEqual({ placed: 2, removed: 1 });
    expect(rt.budget.resident).toBe(1000);
  });
});

describe("the room is checked again after the copy (CS-1784 review)", () => {
  /** A point batch of 72 000 bytes of positions: 9 000 vertices. */
  const big = (key: string): PointBatch => ({
    key,
    crs: "EPSG:4978",
    count: 3000,
    positions: new Float64Array(9000),
  });

  it("refuses a put whose copy no longer fits once a put nested in its copy landed: the total never passes the budget", async () => {
    // The review's probe: a budget of 100 000 bytes, and six puts of 72 000
    // bytes, each made inside the copy of the one before (a proxy's trap).
    const budget = 100_000;
    const { rt, content, host } = await opened(budget);
    const outcomes: string[] = [];
    let most = 0;
    const watch = () => (most = Math.max(most, rt.budget.resident));
    const nested = (depth: number): PointBatch => {
      const target = big(`p${depth}`);
      if (depth === 5) {
        return target;
      }
      let ran = false;
      return new Proxy(target, {
        getOwnPropertyDescriptor(t, field) {
          if (!ran) {
            ran = true;
            put(depth + 1);
          }
          return Reflect.getOwnPropertyDescriptor(t, field);
        },
      });
    };
    const put = (depth: number) => {
      try {
        host.sinks.points.put(nested(depth));
        outcomes[depth] = "held";
      } catch (error) {
        outcomes[depth] =
          error instanceof BoundaryRefusal ? error.rule : String(error);
      }
      watch();
    };
    put(0);
    // The innermost landed; each around it copied while it was held.
    expect(outcomes).toEqual(["room", "room", "room", "room", "room", "held"]);
    expect(most).toBeLessThanOrEqual(budget);
    const one = retainedBytes(big("p5"));
    expect(rt.budget.resident).toBe(one);
    expect([...content.rows.points.keys()]).toEqual(["p5"]);
  });

  it("gives nothing to a put refused after its copy by the sink's own checks", async () => {
    const { rt, content, host } = await opened();
    // An image's pixels must be 4 bytes a pixel: checked once copied.
    expect(() =>
      host.sinks.images.put({
        ...image(),
        pixels: { format: "rgba8", data: new Uint8Array(15) },
      }),
    ).toThrow(RangeError);
    expect(content.rows.images.size).toBe(0);
    expect(rt.budget.resident).toBe(0);
    // A writable source names every row: checked once copied.
    const { rt: rt2, content: writable } = await (async () => {
      const made = runtime();
      const c = await made.rt.open(
        {
          url: "https://data.test/w.sample",
          options: { writable: true },
        },
        { name: "tests:w" },
      );
      return { rt: made.rt, content: c };
    })();
    const sinks = (writable.contentSource as unknown as SampleSource).host
      .sinks;
    expect(() => sinks.points.put({ ...points(), names: undefined })).toThrow(
      /name/,
    );
    expect(writable.rows.points.size).toBe(0);
    expect(rt2.budget.resident).toBe(0);
  });
});

describe("the meter keeps each sink's keys apart (CS-1784 review)", () => {
  /** A render feature's rows of `count` floats under `key`. */
  const floats = (key: string, count: number): CustomRows => ({
    key,
    count,
    columns: { v: new Float32Array(count) },
  });

  it("charges a key in one custom sink apart from a key in another, whatever characters their names hold", async () => {
    const { rt, content, host } = await opened();
    const big = floats("c", 10_000); // 40 000 bytes of values
    const small = floats("b\u0000c", 1);
    host.sinks.custom("a\u0000b").put(big);
    const bigBytes = retainedBytes(big);
    expect(rt.budget.resident).toBe(bigBytes);
    host.sinks.custom("a").put(small);
    expect(rt.budget.resident).toBe(bigBytes + retainedBytes(small));
    host.sinks.custom("a").remove("b\u0000c");
    // The 40 KB batch is still held, and still charged.
    expect(rt.budget.resident).toBe(bigBytes);
    expect(content.rows.custom.get("a\u0000b")?.has("c")).toBe(true);
    host.sinks.custom("a\u0000b").remove("c");
    expect(rt.budget.resident).toBe(0);
  });

  it("removes a feed's deleted row from each batch that holds it, however the sinks' names and keys run together", () => {
    const rows = new ContentRows(namespaceOf(ContentName.declared("s")));
    rows.writable = true;
    const sinks = rows.sinks();
    const named = (key: string): CustomRows => ({
      ...floats(key, 1),
      names: ["x"],
    });
    sinks.custom("a\u0000b").put(named("c"));
    sinks.custom("a").put(named("b\u0000c"));
    const id = namespaceOf(ContentName.declared("s")).featureId("x");
    expect(rows.rowsOf(id)).toHaveLength(2);
    rows.applyFeed([{ op: "delete", key: "x", id }]);
    expect(rows.rowsOf(id)).toHaveLength(0);
    expect(rows.custom.get("a\u0000b")?.get("c")?.batch.count).toBe(0);
    expect(rows.custom.get("a")?.get("b\u0000c")?.batch.count).toBe(0);
  });
});

describe("a feed's patch is charged once per batch, by what it writes (CS-1784 review)", () => {
  const ROWS = 100_000;
  const UPDATES = 1000;

  /** A named point batch of `ROWS` rows with a string column, both counting their element reads. */
  function counted() {
    let reads = 0;
    let counting = false;
    const counting_ = <T extends object>(array: T): T =>
      new Proxy(array, {
        get(target, field, receiver) {
          if (counting && typeof field === "string" && /^\d+$/.test(field)) {
            reads++;
          }
          return Reflect.get(target, field, receiver) as unknown;
        },
      });
    const names = counting_(Array.from({ length: ROWS }, (_, i) => `r${i}`));
    const label = counting_(Array.from({ length: ROWS }, () => "ab"));
    const batch: PointBatch = {
      key: "big",
      crs: "EPSG:4978",
      count: ROWS,
      positions: new Float64Array(ROWS * 3),
      properties: { label },
      names,
    };
    return {
      batch,
      start: () => {
        counting = true;
        reads = 0;
      },
      stop: () => {
        counting = false;
        return reads;
      },
    };
  }

  it("reads each written cell once for 1000 updates to a 100 000-row batch, and meters the batch once", () => {
    const namespace = namespaceOf(ContentName.declared("s"));
    const rows = new ContentRows(namespace);
    rows.writable = true;
    const metered: number[] = [];
    rows.meter = (_sink, _key, bytes) => void metered.push(bytes);
    const { batch, start, stop } = counted();
    rows.sinks().points.put(batch);
    const before = metered.at(-1)!;
    expect(before).toBe(retainedBytes(batch));
    // Each update lengthens one row's label by 2 code units: 4 bytes.
    const ops = Array.from({ length: UPDATES }, (_, i) => ({
      op: "update" as const,
      key: `r${i * 97}`,
      id: namespace.featureId(`r${i * 97}`),
      patch: { properties: { label: "abcd" } },
    }));
    start();
    expect(rows.applyFeed(ops)).toEqual([]);
    const reads = stop();
    // O(k): one read of each written cell, never a walk of the batch's n rows.
    expect(reads).toBeLessThanOrEqual(UPDATES);
    expect(metered).toHaveLength(2); // the put, then the patch, once
    expect(metered[1]).toBe(before + UPDATES * 4);
    expect(metered[1]).toBe(retainedBytes(batch));
  });

  it("invalidates a batch a patch lengthens past the room, and charges one that fits", async () => {
    const { rt, content, host } = await opened(200);
    const batch: PointBatch = {
      key: "s",
      crs: "EPSG:4978", // 18 bytes
      count: 1,
      positions: new Float64Array(3), // 24 bytes
      properties: { label: ["ab"] }, // 10 + 4 bytes
      names: ["s0"], // 4 bytes
    };
    host.sinks.points.put(batch);
    const held = retainedBytes(batch); // 62 bytes, with its key's 2
    expect(rt.budget.resident).toBe(held);
    const update = (label: string) =>
      host.changed({
        kind: "features",
        changes: {
          id: `cs-${label.length}`,
          source: "s",
          ops: [{ op: "update", key: "s0", patch: { properties: { label } } }],
        },
      });
    // 20 more code units (40 bytes) fit beside 62 bytes in 200.
    update("a".repeat(22));
    expect(rt.budget.resident).toBe(held + 40);
    expect(content.rows.points.has("s")).toBe(true);
    // 100 more (200 bytes) don't: the batch is invalidated, its charge back.
    update("a".repeat(122));
    expect(content.rows.points.has("s")).toBe(false);
    expect(rt.budget.resident).toBe(0);
  });
  it("invalidates a batch a patch lengthens past the room even when a delete in the same change set puts it again", async () => {
    const run = async (grow: boolean) => {
      const { rt, content, host } = await opened(20_000);
      host.sinks.points.put({
        key: "s",
        crs: "EPSG:4978",
        count: 10,
        positions: new Float64Array(30),
        properties: { label: Array.from({ length: 10 }, () => "ab") },
        names: Array.from({ length: 10 }, (_, i) => `s${i}`),
      });
      const ops: unknown[] = grow
        ? [0, 1, 2, 3, 4].map((i) => ({
            op: "update",
            key: `s${i}`,
            patch: { properties: { label: "a".repeat(5000) } },
          }))
        : [];
      ops.push({ op: "delete", key: "s9" });
      host.changed({
        kind: "features",
        changes: { id: "cs-del", source: "s", ops },
      } as never);
      return {
        held: content.rows.points.has("s"),
        resident: rt.budget.resident,
      };
    };
    const grown = await run(true);
    expect(grown.held).toBe(false);
    expect(grown.resident).toBe(0);
    expect(grown.resident).toBeLessThanOrEqual(20_000);
    // Control: a delete alone still removes its row and keeps the batch.
    const alone = await run(false);
    expect(alone.held).toBe(true);
    expect(alone.resident).toBeGreaterThan(0);
  });
});
