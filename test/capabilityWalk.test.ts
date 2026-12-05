// The capability walk (CS-1049's rule 8, row 5: CS-1512): registered code
// gets frozen objects the engine built, every function on them an inlet or
// an outlet (an inlet with no parameters), each annotated. This walks what
// the engine made from each capability: a content source's `SourceHost`
// (and what its members hand back), and a render feature's registrar,
// stage handle and context. It stops at typed arrays, an `Error`'s
// `stack`, and promises. It refuses an object that isn't frozen, an
// accessor, a Proxy, an engine object, and a function that isn't an
// inlet. It requires a complete annotation on each inlet's root and on
// each tagged case, then ends each capability's container and checks every
// member it found against its annotation's `afterEnd`.
//
// What today's code still breaks is listed in PENDING, each with the item
// that fixes it; an entry that matches nothing fails, so a fix removes it.
import { types } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BoundaryRefusal,
  inletSpecOf,
  isInlet,
} from "../packages/core/src/boundary/copyIn.ts";
import {
  incomplete,
  outcomesOf,
  type InletSpec,
} from "../packages/core/src/boundary/schema.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import {
  MaterialFlags,
  registerRenderFeature,
  type RenderFeatureContext,
  type RenderFeaturePassRegistrar,
  type RenderFeatureStageHandle,
} from "../packages/core/src/index.ts";
import { Engine } from "../packages/core/src/scene/Engine.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { View } from "../packages/core/src/scene/View.ts";
import { World } from "../packages/core/src/scene/World.ts";
import type { SourceContent } from "../packages/core/src/source/content.ts";
import { SourceRuntime } from "../packages/core/src/source/runtime.ts";
import type { SourceHost } from "../packages/core/src/source/types.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { SampleSource } from "./fixtures/sources/sampleKind.ts";
import { INLET_SEAMS } from "./inletSeams.ts";

const SAMPLE = new URL("./fixtures/sources/sampleKind.ts", import.meta.url);

/**
 * What today's capabilities still break, by the item that fixes each:
 * CS-1189 (row 4) makes the host, its draw sink, `fetch`, `clock`,
 * `textureTarget` and `resident`, `jobs.submit`'s job and the render feature
 * context capabilities; CS-1513 (row 6) the model sink an engine kind's
 * source gets, and the outside kinds' refusing one.
 */
const PENDING: Readonly<
  Record<"host" | "feature", readonly (readonly [RegExp, string])[]>
> = {
  host: [
    [/^host: not frozen$/, "CS-1189"],
    [/^host\.jobs: not frozen$/, "CS-1189"],
    [/^host\.budget: not frozen$/, "CS-1189"],
    [/^host\.sinks: not frozen$/, "CS-1189"],
    [/^host\.budget\.resident: an accessor$/, "CS-1189"],
    [/^host\.clock: an accessor$/, "CS-1189"],
    [/^host\.textureTarget: an accessor$/, "CS-1189"],
    [/^host\.fetch: a function that isn't an inlet or an outlet$/, "CS-1189"],
    [/^host\.sinks\.draws: a Proxy$/, "CS-1189"],
    [/^job: not frozen$/, "CS-1189"],
    [/^job\.state: an accessor$/, "CS-1189"],
    [/^job\.cancel: a function that isn't an inlet or an outlet$/, "CS-1189"],
    [
      /^host\.sinks\.models\.put: a function that isn't an inlet or an outlet$/,
      "CS-1513",
    ],
    [
      /^host\.sinks\.models\.remove: a function that isn't an inlet or an outlet$/,
      "CS-1513",
    ],
  ],
  // Every function of the context, by name: it goes through the boundary in CS-1189.
  feature: [
    [
      /^context\.draws\.addMesh: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.removeMesh: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.addDraw: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.removeDraw: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.hasDraw: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.setColor: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.setVisible: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.setViewMask: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.setMaterial: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.draws\.setShader: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.materials\.add: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.materials\.remove: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.rays\.castRays: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
    [
      /^context\.rays\.standing: a function that isn't an inlet or an outlet$/,
      "CS-1189",
    ],
  ],
};

/** A problem the walk found: `<path>: <what>`. */
type Problem = string;

/**
 * Every problem of what is reachable from `root` by own properties, and
 * every inlet found on the way, by its path.
 */
function walk(
  root: unknown,
  name: string,
  inlets: Map<(...args: unknown[]) => unknown, string>,
): Problem[] {
  const out: Problem[] = [];
  const seen = new Set<unknown>();
  const visit = (value: unknown, path: string): void => {
    if (
      (typeof value !== "object" && typeof value !== "function") ||
      value === null ||
      seen.has(value)
    ) {
      return;
    }
    seen.add(value);
    if (types.isProxy(value)) {
      out.push(`${path}: a Proxy`);
      return;
    }
    if (
      ArrayBuffer.isView(value) ||
      types.isAnyArrayBuffer(value) ||
      types.isPromise(value)
    ) {
      return;
    }
    if (typeof value === "function") {
      if (isInlet(value)) {
        inlets.set(value as (...args: unknown[]) => unknown, path);
      } else {
        out.push(`${path}: a function that isn't an inlet or an outlet`);
      }
      return;
    }
    for (const [type, label] of [
      [Engine, "the engine"],
      [World, "a world"],
      [View, "a view"],
      [SourceRuntime, "the source runtime"],
    ] as const) {
      if (value instanceof type) {
        out.push(`${path}: an engine object (${label})`);
        return;
      }
    }
    const proto: unknown = Object.getPrototypeOf(value);
    if (
      proto !== Object.prototype &&
      proto !== null &&
      proto !== Array.prototype &&
      !(value instanceof Error)
    ) {
      out.push(`${path}: an engine object (of a class)`);
      return;
    }
    if (!Object.isFrozen(value)) {
      out.push(`${path}: not frozen`);
    }
    for (const key of Reflect.ownKeys(value)) {
      if (value instanceof Error && key === "stack") {
        continue; // V8 makes it an accessor of its own: the engine's text
      }
      const at = `${path}.${String(key)}`;
      const d = Object.getOwnPropertyDescriptor(value, key)!;
      if (d.get || d.set) {
        out.push(`${at}: an accessor`);
        continue;
      }
      visit(d.value, at);
    }
  };
  visit(root, name);
  return out;
}

/** Each problem `pending` doesn't excuse, and each of its entries that excuses none. */
function unexcused(
  found: readonly Problem[],
  pending: readonly (readonly [RegExp, string])[],
): {
  problems: Problem[];
  stale: string[];
} {
  const used = new Set<RegExp>();
  const problems = found.filter((problem) => {
    const entry = pending.find(([pattern]) => pattern.test(problem));
    if (entry) {
      used.add(entry[0]);
    }
    return entry === undefined;
  });
  const stale = pending
    .filter(([pattern]) => !used.has(pattern))
    .map(([pattern, item]) => `${String(pattern)} (${item})`);
  return { problems, stale };
}

/**
 * Each member's outcome once its container ended: what its annotation's
 * `afterEnd` says, checked by calling it with no argument. An ended inlet
 * reads none, so a boundary refusal is the wrong outcome too.
 */
function afterEnd(
  inlets: ReadonlyMap<(...args: unknown[]) => unknown, string>,
): string[] {
  const wrong: string[] = [];
  for (const [fn, path] of inlets) {
    const spec = inletSpecOf(fn)!;
    let thrown: unknown;
    let returned: unknown;
    try {
      returned = fn();
    } catch (error) {
      thrown = error;
    }
    const did =
      thrown === undefined
        ? returned === undefined
          ? "drop"
          : "returned"
        : thrown instanceof BoundaryRefusal
          ? "read its argument and refused it"
          : thrown instanceof Error &&
              thrown.message.startsWith(`${spec.name}: `)
            ? "throw"
            : "threw something else";
    const want = spec.outcome.afterEnd === "drop" ? "drop" : "throw";
    if (did !== want) {
      wrong.push(`${path} (${spec.name}): ${did}, its annotation says ${want}`);
    }
  }
  return wrong;
}

describe("every inlet's outcome is a complete annotation (CS-1512)", () => {
  it("on its root and on each case of each tagged schema, however nested, each its own", () => {
    const lacks: string[] = [];
    for (const { inlets } of INLET_SEAMS) {
      for (const spec of inlets as readonly InletSpec[]) {
        for (const placed of outcomesOf(spec)) {
          const where = `${spec.name} ${placed.path}${placed.case ? ` (${placed.case})` : ""}`;
          if (!placed.own) {
            lacks.push(`${where}: no annotation of its own`);
          }
          for (const field of incomplete(placed.outcome)) {
            lacks.push(`${where}: no ${field}`);
          }
          if (placed.outcome.bytes > spec.outcome.bytes) {
            lacks.push(`${where}: more bytes than its inlet's budget`);
          }
        }
      }
    }
    expect(lacks).toEqual([]);
  });
});

describe("a content source's host (CS-1512)", () => {
  let rt: SourceRuntime;
  let content: SourceContent;
  let host: SourceHost;
  beforeEach(async () => {
    const jobs = new Jobs({ size: 1, post: () => {} });
    rt = SourceRuntime.make({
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
      report: () => {},
    });
    rt.registerKind({ id: "sample", module: SAMPLE });
    content = await rt.open({ url: "https://data.test/city.sample" });
    host = (content.contentSource as unknown as SampleSource).host;
  });
  afterEach(() => rt.destroy());

  it("is frozen capabilities all the way down, every function an inlet, but what PENDING names", () => {
    const inlets = new Map<(...args: unknown[]) => unknown, string>();
    const found = [
      ...walk(host, "host", inlets),
      ...walk(host.sinks.custom("probe:rows"), "custom", inlets),
      ...walk(
        host.jobs.submit({ type: "test:sum", payload: {} }),
        "job",
        inlets,
      ),
    ];
    const { problems, stale } = unexcused(found, PENDING.host);
    expect(problems).toEqual([]);
    expect(stale).toEqual([]);
    expect(inlets.size).toBeGreaterThan(10);
  });

  it("once its content is destroyed, each inlet does what its annotation says", () => {
    const inlets = new Map<(...args: unknown[]) => unknown, string>();
    walk(host, "host", inlets);
    walk(host.sinks.custom("probe:rows"), "custom", inlets);
    content.destroy();
    expect(afterEnd(inlets)).toEqual([]);
    // Both kinds are there: a push and a release drop, a put throws.
    const kinds = new Set(
      [...inlets.keys()].map((fn) => inletSpecOf(fn)!.outcome.afterEnd),
    );
    expect([...kinds].sort()).toEqual(["drop", "throw"]);
  });
});

describe("a render feature's registrar, stage handle and context (CS-1512)", () => {
  let engine: Engine;
  let world: World;
  beforeEach(async () => {
    engine = await fakeEngine();
    world = engine.createWorld();
    const view = engine.addView({ target: new OffscreenTarget(16, 16), world });
    void view;
  });
  afterEach(() => engine.destroy());

  /** A feature that keeps what the engine handed it. */
  function kept() {
    const held: {
      context?: RenderFeatureContext;
      registrar?: RenderFeaturePassRegistrar;
      handle?: RenderFeatureStageHandle;
    } = {};
    const registration = registerRenderFeature(engine, world, {
      id: "probe:walk",
      renderer: "webgpu",
      declares: { ids: "none", rays: "skipped", shadows: "none" },
      create(context) {
        held.context = context;
        const mesh = context.draws.addMesh(createBox());
        const material = context.materials.add({
          baseColor: [1, 1, 1, 0.5],
          flags: MaterialFlags.alphaBlend | MaterialFlags.blendedOnly,
        });
        const draw = context.draws.addDraw({
          mesh,
          material,
          origin: new Float64Array([6_378_137, 0, 0]),
        });
        return {
          register(slots) {
            held.registrar = slots;
            slots.add({
              slot: "translucent",
              name: "glass",
              reads: ["depth"],
              writes: ["color"],
              draws: [draw],
            });
            held.handle = slots.add({
              slot: "scene",
              name: "tint",
              reads: ["color"],
              writes: ["color"],
              stage: {
                kind: "look",
                label: "tint",
                shader:
                  "fn postStage(input: PostInput) -> vec4<f32> { return postColorAt(input.pixel); }",
              },
            });
          },
          dispose() {},
        };
      },
    });
    engine.renderFrame();
    expect(engine.errors.filter((e) => e.kind === "resource")).toEqual([]);
    return { held, registration };
  }

  it("are frozen capabilities, every function an inlet, but what PENDING names", () => {
    const { held } = kept();
    const inlets = new Map<(...args: unknown[]) => unknown, string>();
    const found = [
      ...walk(held.registrar, "registrar", inlets),
      ...walk(held.handle, "handle", inlets),
      ...walk(held.context, "context", inlets),
    ];
    const { problems, stale } = unexcused(found, PENDING.feature);
    expect(problems).toEqual([]);
    expect(stale).toEqual([]);
    expect([...inlets.values()].sort()).toEqual([
      "handle.setEnabled",
      "handle.setUniform",
      "registrar.add",
    ]);
  });

  it("once their containers end, each member does what its annotation says: the registrar's is its register call, the handle's the feature's registration", () => {
    const { held, registration } = kept();
    const registrar = new Map<(...args: unknown[]) => unknown, string>();
    walk(held.registrar, "registrar", registrar);
    // Its register call has returned.
    expect(afterEnd(registrar)).toEqual([]);
    const handle = new Map<(...args: unknown[]) => unknown, string>();
    walk(held.handle, "handle", handle);
    held.handle!.setEnabled(true); // live until its feature ends
    registration.dispose();
    expect(afterEnd(handle)).toEqual([]);
  });
});
