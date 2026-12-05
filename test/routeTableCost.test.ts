// What a second polygon or lattice of a kind costs the device (CS-56): the
// polygon's edges are a table and a lattice's control points parameters, so
// the source is the kind's, and the compiled route, its shader modules and
// its pipelines are made once per kind. Counted on the fake GPU, so these
// are numbers of compiles, not times.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFrameCatalog } from "../packages/frames/src/catalog.ts";
import { createFramesResolver } from "../packages/frames/src/resolver.ts";
import { curvilinearFrame } from "../packages/frames/src/curvilinearFrame.ts";
import type { CurvilinearFrameSpec } from "../packages/core/src/camera/route.ts";
import { flatten } from "../packages/core/src/georeference/flatten.ts";
import { EARTH } from "../packages/core/src/scene/Body.ts";
import { createBox } from "../packages/core/src/scene/meshes.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { lattice } from "../packages/core/src/transforms/lattice.ts";
import { fromFixParts } from "../packages/core/src/transform/centerTerm.ts";
import {
  clearCompileCache,
  compileRoute,
} from "../packages/core/src/transform/compile.ts";
import {
  affine,
  TransformGraph,
  curvilinear,
  type CurvilinearEdge,
} from "../packages/core/src/transform/graph.ts";
import { routeBetween } from "../packages/core/src/transform/route.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";
import { syntheticFrameData } from "./syntheticFrames.ts";

const R = 6_378_137;
let created = { modules: 0, pipelines: 0 };
let engine: Engine;

// Each case gets a device, counters, an engine and a compile cache of its
// own, so what it counts is what it makes: not what an earlier case in the
// file, or another file in the worker, compiled first (shuffled order and
// load change that, and a count of zero for "the first of its kind" then
// stands for a cache hit).
beforeEach(async () => {
  installGpuGlobals();
  clearCompileCache();
  created = { modules: 0, pipelines: 0 };
  const counts = created;
  const device = fakeDevice({});
  const wrapped = device as unknown as Record<string, unknown>;
  const module = device.createShaderModule.bind(device);
  wrapped.createShaderModule = (d: GPUShaderModuleDescriptor) => {
    counts.modules++;
    return module(d);
  };
  for (const name of [
    "createRenderPipeline",
    "createRenderPipelineAsync",
    "createComputePipeline",
    "createComputePipelineAsync",
  ]) {
    const make = (device as unknown as Record<string, (d: unknown) => unknown>)[
      name
    ]!.bind(device);
    wrapped[name] = (d: unknown) => {
      counts.pipelines++;
      return make(d);
    };
  }
  installFakeNavigator(device);
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  engine = await Engine.create({ limits: "adapter" });
});

afterEach(() => {
  engine.destroy();
});

/** A frame spec over a curvilinear edge: its float64 map and its spec for the compiled route. */
function specOf(edge: CurvilinearEdge): CurvilinearFrameSpec {
  const spec = edge.spec;
  return {
    revision: 0,
    description: spec.id ?? "edge",
    forward: (p, out, jacobian) => {
      spec.forward(p, spec.params, out, jacobian);
      return out;
    },
    curvilinear: spec,
  };
}

/** One world, a box drawn through the spec; settled. `rebind` binds the same anchor to another spec and settles. */
async function drawIn(spec: CurvilinearFrameSpec, reports?: string[]) {
  const world = engine.createWorld({ maxDraws: 8 });
  const catalog = createFrameCatalog({ data: syntheticFrameData() });
  const itrf = catalog.get("ITRF");
  const frame = curvilinearFrame("x", itrf, spec);
  catalog.add(frame);
  const resolver = createFramesResolver(catalog);
  const earth = world.bodyAnchor(EARTH);
  resolver.bindAnchor(earth, frame);
  engine.cameras.setResolver(world, resolver);
  const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  engine.cameras.setRig(view, {
    position: { frame: itrf },
    orientation: { kind: "free" },
  });
  const transform = world.addTransform(
    Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R + 1000, 0, 0, 1),
    earth,
  );
  const handle = world.addDraw({ mesh: world.addMesh(createBox()), transform });
  const step = (): boolean => {
    engine.cameras.update();
    return world.curvilinearMaps.frame(
      [{ id: engine.scene.viewIds.get(view)!, routes: view.anchorRoutes() }],
      Infinity,
      (m) => {
        // A refusal is said once; a test that expects one collects it.
        if (!reports) {
          throw new Error(m);
        }
        reports.push(m);
      },
    );
  };
  // The route compiler loads on demand and pipelines are made
  // asynchronously. A tick says whether the world still waits for either
  // (`frame` returns true while a route queues, awaits Cesium IR or has
  // pipelines pending), so settling is waiting for that to be false on two
  // ticks running, never a count of ticks or a stretch of time: a loaded
  // machine takes as long as it takes, and the test's own time limit is the
  // hang guard.
  const settle = async () => {
    for (let quiet = 0; quiet < 2;) {
      quiet = step() ? 0 : quiet + 1;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  await settle();
  let count = 0;
  const rebind = async (next: CurvilinearFrameSpec) => {
    const again = curvilinearFrame(`x${++count}`, itrf, next);
    catalog.add(again);
    resolver.bindAnchor(earth, again);
    await settle();
  };
  return { world, handle, rebind };
}

/** One world, a box drawn through the spec; settled. */
async function draw(spec: CurvilinearFrameSpec) {
  return (await drawIn(spec)).world;
}

/** How many of the world's draws go by a route. */
const routedIn = (world: unknown): number =>
  (world as Awaited<ReturnType<typeof draw>>).curvilinearStats().draws.routed;

/** What `make` cost the device. */
async function cost(make: () => Promise<unknown>) {
  const before = { ...created };
  const result = await make();
  return {
    result,
    modules: created.modules - before.modules,
    pipelines: created.pipelines - before.pipelines,
  };
}

/** A regular pentagon of circumradius `half` degrees about the origin, turned by `rotate` radians. */
const pentagon = (half: number, rotate = 0): [number, number][] =>
  [0, 1, 2, 3, 4].map((k) => {
    const a = (2 * Math.PI * k) / 5 + rotate;
    return [half * Math.cos(a), half * Math.sin(a)];
  });

describe("a second shape of a kind costs the device nothing", () => {
  it("flattens: two polygons whose edges round to one row count share the route's modules and pipelines", async () => {
    const polygon = (vertices: [number, number][]) =>
      specOf(flatten({ polygon: vertices, height: 0, falloff: 100 }));
    // Five vertices and six round up to 8 rows: one kind.
    const five = pentagon(0.01);
    const six: [number, number][] = [...pentagon(0.012, 0.3), [0.013, 0.002]];
    const first = await cost(() => draw(polygon(five)));
    expect(first.modules).toBeGreaterThan(0);
    expect(routedIn(first.result)).toBe(1);
    // The second polygon, in a world of its own: the route compiled for the
    // first serves it, with no module or pipeline made.
    const second = await cost(() => draw(polygon(six)));
    expect(routedIn(second.result)).toBe(1);
    expect({ modules: second.modules, pipelines: second.pipelines }).toEqual({
      modules: 0,
      pipelines: 0,
    });
    // Nine vertices round up to 16 rows: another kind, which the counter sees.
    const nine: [number, number][] = Array.from({ length: 9 }, (_, k) => {
      const a = (2 * Math.PI * k) / 9;
      return [0.01 * Math.cos(a), 0.01 * Math.sin(a)];
    });
    const third = await cost(() => draw(polygon(nine)));
    expect(third.modules).toBeGreaterThan(0);
  });

  it("lattices: two lattices of one degree share the route's modules and pipelines", async () => {
    const box = (displacement: number) =>
      specOf(
        lattice({
          origin: [R + 900, -200, -200],
          axes: [
            [400, 0, 0],
            [0, 400, 0],
            [0, 0, 400],
          ],
          degree: [1, 1, 1],
          displacements: (i, j, k) => [displacement * (i + j + k), 0, 0],
        }),
      );
    const first = await cost(() => draw(box(3)));
    expect(first.modules).toBeGreaterThan(0);
    const second = await cost(() => draw(box(7)));
    expect(routedIn(second.result)).toBe(1);
    expect({ modules: second.modules, pipelines: second.pipelines }).toEqual({
      modules: 0,
      pipelines: 0,
    });
  });
});

describe("one compiled flatten route, two polygons", () => {
  it("reads each route's own edges: the center constants are each polygon's map", () => {
    clearCompileCache();
    const route = (polygon: [number, number][]) => {
      const graph = new TransformGraph();
      const world = graph.root("world");
      const step = graph.add(
        "flat",
        world,
        // Height 0: it is separable, so the record holds F(c) with it at 0.
        flatten({ polygon, height: 0, falloff: 300 }),
      );
      const content = graph.add(
        "content",
        step,
        affine({
          matrix: Float64Array.of(
            1,
            0,
            0,
            0,
            0,
            1,
            0,
            0,
            0,
            0,
            1,
            0,
            0,
            0,
            0,
            1,
          ),
        }),
      );
      return routeBetween(content, world);
    };
    const a = route(pentagon(0.01));
    const b = route([...pentagon(0.02, 0.4), [0.021, 0.003]]);
    const ca = compileRoute(a);
    const cb = compileRoute(b);
    if (!ca.ok || !cb.ok) {
      throw new Error("refused");
    }
    // One program for both: the same key and the same shader.
    expect(cb.key).toBe(ca.key);
    expect(cb.wgsl).toBe(ca.wgsl);
    // The per-view uniforms are each polygon's own: the first edge's x extent.
    const slotOf = (c: typeof ca) =>
      Object.entries(c.uniformsLayout.fields).find(([name]) =>
        name.endsWith("edges.ex#0"),
      )![1];
    const startOf = (r: typeof a, c: typeof ca) => {
      const values = c.paramValues(r);
      return values[
        Object.keys(values).find((k) => k.endsWith("edges.ex#0"))!
      ]!;
    };
    expect(ca.fillUniforms(a)[slotOf(ca)]).toBe(Math.fround(startOf(a, ca)));
    expect(cb.fillUniforms(b)[slotOf(cb)]).toBe(Math.fround(startOf(b, cb)));
    expect(ca.fillUniforms(a)[slotOf(ca)]).not.toBe(
      cb.fillUniforms(b)[slotOf(cb)],
    );
    const want = new Float64Array(3);
    for (const [r, c] of [
      [a, ca],
      [b, cb],
    ] as const) {
      // Inside each polygon (pulled 900 m down to the ellipsoid), in the
      // second's falloff only, and outside both.
      for (const [lon, lat] of [
        [0, 0],
        [0.004, -0.003],
        [0.05, 0.05],
      ] as const) {
        const p = cartesian(lon, lat, 900);
        r.forward(p, want);
        const record = c.centerConstants(p);
        for (let axis = 0; axis < 3; axis++) {
          const got = fromFixParts(
            record,
            c.perDrawLayout.fields.out! + 4 * axis,
          );
          expect(Math.abs(got - want[axis]!)).toBeLessThan(1e-6);
        }
      }
    }
  });
});

/** A point at a longitude and latitude (degrees) and a height on WGS84, in ECEF meters. */
function cartesian(lon: number, lat: number, height: number): Float64Array {
  const a = 6_378_137;
  const e2 = 6.69437999014e-3;
  const phi = (lat * Math.PI) / 180;
  const lambda = (lon * Math.PI) / 180;
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  return Float64Array.of(
    (n + height) * Math.cos(phi) * Math.cos(lambda),
    (n + height) * Math.cos(phi) * Math.sin(lambda),
    (n * (1 - e2) + height) * Math.sin(phi),
  );
}

describe("an anchor rebound to another polygon of its bucket", () => {
  it("draws the new polygon: its uniforms and center constants are the new edges'", async () => {
    const polygon = (vertices: [number, number][]) =>
      specOf(flatten({ polygon: vertices, height: 0, falloff: 100 }));
    const five = pentagon(0.01);
    const six: [number, number][] = [...pentagon(0.02, 0.4), [0.021, 0.003]];
    const startOf = (vertices: [number, number][]) =>
      flatten({ polygon: vertices, height: 0, falloff: 100 }).spec.tables!
        .edges!.ex![0]!;
    // The two polygons' first edges start at different places.
    expect(startOf(five)).not.toBe(startOf(six));
    const { world, handle, rebind } = await drawIn(polygon(five));
    const anchorOf = () => world.curvilinearMaps.routes.routeOf(handle.index)!;
    const first = anchorOf();
    const readStart = (anchor: ReturnType<typeof anchorOf>) => {
      const values = anchor.compiled.paramValues(anchor.bridged.route);
      return values[
        Object.keys(values).find((k) => k.endsWith("edges.ex#0"))!
      ]!;
    };
    expect(readStart(first)).toBe(startOf(five));
    await rebind(polygon(six));
    expect(world.curvilinearStats().draws.routed).toBe(1);
    const anchor = anchorOf();
    // The same bucket, so the same compiled program, and the draw is
    // routed again; what it reads is the new polygon's.
    expect(anchor.compiled.key).toBe(first.compiled.key);
    expect(readStart(anchor)).toBe(startOf(six));
    const slot = Object.entries(anchor.compiled.uniformsLayout.fields).find(
      ([name]) => name.endsWith("edges.ex#0"),
    )![1];
    expect(anchor.uniforms[slot]).toBe(Math.fround(startOf(six)));
  });
});

describe("a refused table, then a valid one of the same source", () => {
  // One source for both: a shift by the row of x. The tables are what differ.
  const source = `(p, params) => {
    const i = search(params.t.s, p[0]);
    return [p[0] + params.t.v[i], p[1], p[2]];
  }`;
  const shift = (s: number[], v: number[]) =>
    specOf(
      curvilinear({
        id: "shift",
        params: {},
        source,
        tables: { t: { s, v } },
        forward: (p, _values, out) => {
          out[0] =
            p[0]! +
            v[
              Math.max(
                0,
                s.findLastIndex((x) => x <= p[0]!),
              )
            ]!;
          out[1] = p[1]!;
          out[2] = p[2]!;
        },
      }),
    );

  it("compiles the second: the refusal belongs to the first's tables, not to the source", async () => {
    // Searched column unsorted: the compiler refuses it, and the draw is fitted.
    const reports: string[] = [];
    const { world, rebind } = await drawIn(
      shift([0, 20, 10], [1, 2, 3]),
      reports,
    );
    expect(world.curvilinearStats().draws.routed).toBe(0);
    expect(reports.join("\n")).toContain(
      "table 't': column 's' is searched, so its rows are sorted ascending",
    );
    await rebind(shift([0, 10, 20], [1, 2, 3]));
    expect(world.curvilinearStats().draws.routed).toBe(1);
  });
});

describe("a polygon too big to unroll", () => {
  const route = (vertices: number) => {
    const polygon: [number, number][] = Array.from(
      { length: vertices },
      (_, k) => [
        0.01 * Math.cos((2 * Math.PI * k) / vertices),
        0.01 * Math.sin((2 * Math.PI * k) / vertices),
      ],
    );
    const graph = new TransformGraph();
    const world = graph.root("world");
    const step = graph.add(
      "flat",
      world,
      flatten({ polygon, height: 0, falloff: 100 }),
    );
    const content = graph.add(
      "content",
      step,
      affine({
        matrix: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
      }),
    );
    return routeBetween(content, world);
  };

  it("refuses more than 1,024 rows, naming the table and the limit", () => {
    clearCompileCache();
    const c = compileRoute(route(1025));
    expect(c.ok).toBe(false);
    expect(c.ok ? "" : c.reason).toBe(
      `curvilinear step "flatten:2048rows": table 'edges' has 2,048 rows, and a compiled route unrolls its rows up to 1,024 (a polygon of up to 1,024 vertices)`,
    );
  });

  it("compiles 1,024 rows, whose df64 center pass would need more than a uniform buffer holds: the center values come from the CPU", () => {
    clearCompileCache();
    const big = compileRoute(route(513));
    if (!big.ok) {
      throw new Error(big.reason);
    }
    expect(big.centerConstantsWgsl).toBeUndefined();
    // A pentagon's center pass fits, and runs.
    const small = compileRoute(route(5));
    if (!small.ok) {
      throw new Error(small.reason);
    }
    expect(small.centerConstantsWgsl).toBeDefined();
  }, 120_000);
});
