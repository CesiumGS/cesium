// Every change a host can make that shows wakes the on-demand loop itself
// (CS-1775): there is no `requestRender()`. The public members a host writes
// are the thread protocol's `mutation` rows (test/registry/threadProtocol/);
// for the engine's own objects (the engine, a view, its camera, a post stage,
// a world and a point source) each has a case here that makes the change on a settled engine
// and counts the animation frames it asks for and the views it draws. A
// setter that forgets to wake asks for none, and its case fails by name. A new
// mutation member fails until it has a case.
//
// The other owners with mutation members are listed with where their wake is
// shown: they reach the loop through these objects or through the world.
//
// The engine runs on the fake device of test/fakeGpu.ts; requestAnimationFrame
// is a queue flushed by hand, one 60 Hz tick at a time (as
// test/frameLoopSleep.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as v3 from "../packages/core/src/math/vec3.ts";
import { Camera } from "../packages/core/src/scene/Camera.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  createPostStage,
  type PostStage,
} from "../packages/core/src/scene/postStage.ts";
import { projectionFromOrthographic } from "../packages/core/src/scene/projection.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { PointSource } from "../packages/core/src/vector/PointSource.ts";
import { loadThreadProtocol } from "./registry/threadProtocol/index.ts";
import { fakeEngine } from "./fakeGpu.ts";

const R = 6_378_137;

/** What a case has to work on. */
interface Scene {
  readonly engine: Engine;
  readonly view: View;
  readonly stage: PostStage;
  readonly points: PointSource;
}

/**
 * One member's change. `draws`: the views it draws (1: the image changes; 0:
 * it doesn't, and `why` says why). `inPlace`: a vector written in place,
 * which no setter sees: the fingerprint holds it, so the next wake draws it,
 * and the case wakes the loop itself.
 */
type Case =
  | {
      readonly change: (s: Scene) => void;
      readonly draws: 1;
      readonly inPlace?: true;
    }
  | {
      readonly change: (s: Scene) => void;
      readonly draws: 0;
      readonly why: string;
    }
  | { readonly elsewhere: string };

const BUDGET =
  "a budget for a tick's work: how much a tick does, not what it draws";

/** The cases, by owner and member. */
const CASES: Record<string, Record<string, Case>> = {
  Engine: {
    aerosol: { change: ({ engine }) => (engine.aerosol = "urban"), draws: 1 },
    curvilinearBudgetMs: {
      change: ({ engine }) => (engine.curvilinearBudgetMs = 1),
      draws: 0,
      why: BUDGET,
    },
    icrfToFixed: {
      change: ({ engine }) =>
        (engine.icrfToFixed = [0, 1, 0, -1, 0, 0, 0, 0, 1]),
      draws: 1,
    },
    jobBudgetMs: {
      change: ({ engine }) => (engine.jobBudgetMs = 1),
      draws: 0,
      why: BUDGET,
    },
    maximumUploadBytesPerFrame: {
      change: ({ engine }) => (engine.maximumUploadBytesPerFrame = 1 << 20),
      draws: 0,
      why: BUDGET,
    },
    minimumUploadBytesPerFrame: {
      change: ({ engine }) => (engine.minimumUploadBytesPerFrame = 1 << 10),
      draws: 0,
      why: BUDGET,
    },
    moonAxes: {
      change: ({ engine }) => (engine.moonAxes = [0, 1, 0, -1, 0, 0, 0, 0, 1]),
      draws: 1,
    },
    moonPosition: {
      change: ({ engine }) => (engine.moonPosition = [384_400_000, 0, 0]),
      draws: 1,
    },
    occlusionCulling: {
      change: ({ engine }) => (engine.occlusionCulling = "off"),
      draws: 1,
    },
    occlusionFeedback: {
      change: ({ engine }) => (engine.occlusionFeedback = "off"),
      draws: 1,
    },
    renderMode: {
      elsewhere:
        'continuous rendering draws every tick: test/frameLoopSleep.test.ts, "continuous rendering runs every frame until on demand again"',
    },
    sunDirection: {
      change: ({ engine }) => (engine.sunDirection = [0, 1, 0]),
      draws: 1,
    },
    treeBuildMsPerFrame: {
      change: ({ engine }) => (engine.treeBuildMsPerFrame = 1),
      draws: 0,
      why: BUDGET,
    },
    uploadBytesPerFrame: {
      change: ({ engine }) => (engine.uploadBytesPerFrame = 1 << 20),
      draws: 0,
      why: BUDGET,
    },
    visibility: { change: ({ engine }) => (engine.visibility = 20), draws: 1 },
  },
  View: {
    aerialPerspective: {
      change: ({ view }) => (view.aerialPerspective = false),
      draws: 1,
    },
    ambientOcclusion: {
      change: ({ view }) => (view.ambientOcclusion = true),
      draws: 1,
    },
    ambientOcclusionRadius: {
      change: ({ view }) => (view.ambientOcclusionRadius = 7),
      draws: 1,
    },
    background: { change: ({ view }) => (view.background = "color"), draws: 1 },
    camera: {
      change: ({ view }) => {
        const other = new Camera();
        other.lookAt(v3.vec3(R, 0, 0), 0.4, -1, 150);
        view.camera.copyFrom(other);
      },
      draws: 1,
    },
    cityLights: {
      change: ({ view }) => (view.cityLights = !view.cityLights),
      draws: 1,
    },
    clearColor: {
      change: ({ view }) => (view.clearColor = [1, 0, 0]),
      draws: 1,
    },
    clipCaps: {
      change: ({ view }) => (view.clipCaps = { color: [1, 0, 0, 1] }),
      draws: 1,
    },
    clipMask: { change: ({ view }) => (view.clipMask = 1), draws: 1 },
    debug: { change: ({ view }) => (view.debug = "tiles"), draws: 1 },
    enabled: {
      change: ({ view }) => (view.enabled = false),
      draws: 0,
      why: "a disabled view isn't drawn",
    },
    fxaa: { change: ({ view }) => (view.fxaa = !view.fxaa), draws: 1 },
    lighting: {
      change: ({ view }) =>
        (view.lighting = { ...view.lighting, diffuseIbl: 0.5 }),
      draws: 1,
    },
    lodExponent: { change: ({ view }) => (view.lodExponent = 0.9), draws: 1 },
    lodTransitions: {
      change: ({ view }) => (view.lodTransitions = "pop"),
      draws: 1,
    },
    observer: {
      change: ({ view }) => (view.observer = { exposure: { ev100: 14 } }),
      draws: 1,
    },
    occlusionCulling: {
      change: ({ view }) => (view.occlusionCulling = "off"),
      draws: 1,
    },
    occlusionFeedback: {
      change: ({ view }) => (view.occlusionFeedback = "off"),
      draws: 1,
    },
    occlusionState: {
      elsewhere:
        "internal: the renderer's own readback of what drawn depth hides, which it writes after a tick (the engine's \"occlusion\" revision)",
    },
    outputEncoding: {
      change: ({ view }) => (view.outputEncoding = "gamma2.2"),
      draws: 1,
    },
    overlays: {
      change: ({ view }) =>
        void view.overlays.push({
          positions: new Float64Array([R, 0, 0, R, 10, 0]),
          count: 2,
          color: [1, 1, 1, 1],
        }),
      draws: 1,
    },
    shadows: { change: ({ view }) => (view.shadows = !view.shadows), draws: 1 },
    sunDisk: { change: ({ view }) => (view.sunDisk = false), draws: 1 },
    translucencyMethod: {
      change: ({ view }) =>
        (view.translucencyMethod =
          view.translucencyMethod === "exact" ? "moments" : "exact"),
      draws: 1,
    },
    viewport: {
      change: ({ view }) =>
        (view.viewport = { x: 0, y: 0, width: 0.5, height: 1 }),
      draws: 1,
    },
    world: {
      change: ({ engine, view }) => (view.world = engine.createWorld()),
      draws: 1,
    },
  },
  Camera: {
    copyFrom: {
      change: ({ view }) => {
        const other = new Camera();
        other.lookAt(v3.vec3(R, 0, 0), 0.2, -1, 130);
        view.camera.copyFrom(other);
      },
      draws: 1,
    },
    direction: {
      change: ({ view }) => {
        view.camera.direction[0]! += 0.01;
      },
      draws: 1,
      inPlace: true,
    },
    fov: { change: ({ view }) => (view.camera.fov = 0.5), draws: 1 },
    lookAt: {
      change: ({ view }) => view.camera.lookAt(v3.vec3(R, 0, 0), 0.3, -1, 120),
      draws: 1,
    },
    lookAtInFrame: {
      change: ({ view }) =>
        view.camera.lookAtInFrame(
          v3.vec3(R, 0, 0),
          0.3,
          -1,
          120,
          v3.vec3(0, 0, 1),
          v3.vec3(1, 0, 0),
        ),
      draws: 1,
    },
    near: { change: ({ view }) => (view.camera.near = 1), draws: 1 },
    orient: {
      change: ({ view }) => view.camera.orient(v3.vec3(0, 1, 0)),
      draws: 1,
    },
    position: {
      change: ({ view }) => {
        view.camera.position[0]! += 5;
      },
      draws: 1,
      inPlace: true,
    },
    right: {
      change: ({ view }) => {
        view.camera.right[1]! += 0.01;
      },
      draws: 1,
      inPlace: true,
    },
    rotateAroundCenter: {
      change: ({ view }) =>
        view.camera.rotateAroundCenter(v3.vec3(0, 0, 1), 0.01),
      draws: 1,
    },
    setIntrinsics: {
      change: ({ view }) =>
        view.camera.setIntrinsics({
          width: 640,
          height: 360,
          fx: 500,
          fy: 500,
          cx: 330,
          cy: 180,
        }),
      draws: 1,
    },
    setOrthographic: {
      change: ({ view }) =>
        view.camera.setOrthographic({ height: 60, near: -10, far: 1000 }),
      draws: 1,
    },
    setProjection: {
      change: ({ view }) =>
        view.camera.setProjection(
          projectionFromOrthographic(
            { left: -40, right: 40, bottom: -30, top: 30 },
            -10,
            1000,
          ),
        ),
      draws: 1,
    },
    up: {
      change: ({ view }) => {
        view.camera.up[0]! += 0.01;
      },
      draws: 1,
      inPlace: true,
    },
  },
  PostStage: {
    enabled: { change: ({ stage }) => (stage.enabled = false), draws: 1 },
  },
  PointSource: {
    count: { change: ({ points }) => (points.count = 3), draws: 1 },
    delay: { change: ({ points }) => (points.delay = 2), draws: 1 },
  },
  World: {
    submission: {
      change: ({ view }) =>
        (view.world!.submission =
          view.world!.submission === "direct" ? "indirect" : "direct"),
      draws: 0,
      why: "how the world's draws are submitted, not what they draw: the next drawn tick uses it",
    },
  },
};

/** Owners whose writes reach the loop through the objects above, or through a world. */
const ELSEWHERE: Record<string, string> = {
  SceneItem:
    'writes its draws\' records in its world, which marks the views that draw them (test/sceneItems.test.ts; the world path is test/frameLoopSleep.test.ts, "a world change wakes it")',
  Tileset3D:
    "a setting reselects and marks its world's views (test/frameLoopSleep.test.ts, \"a tileset's setting wakes it\")",
  Globe:
    'a tileset of its own: the same path as Tileset3D, its imagery through the engine\'s "imagery" revision',
  ContentItem:
    "a source's content: shows and hides its draws in its world, which marks the views that draw them",
  SourceContent:
    "a source's edits write rows a render feature reads: the engine's \"rows\" revision (test/renderFeatureSlots.test.ts)",
  GraphStage:
    "a stage of a view's observer, which the view watches as it does a post stage's",
  StepwiseSelection:
    "a tileset's selection knobs: they reselect (test/frameLoopSleep.test.ts, \"a tileset's selection knob (maximumScreenSpaceError) wakes it\")",
  BudgetedSelection: "a tileset's selection knobs, as StepwiseSelection",
  GlobeStepwiseSelection: "the globe's selection knobs, as StepwiseSelection",
  OrbitController: "moves a view's camera (Camera's cases)",
  GlobeController: "moves a view's camera (Camera's cases)",
  InspectController: "moves a view's camera (Camera's cases)",
  FetchProvider:
    "the default fetch for new requests: changes what loads later, not what is drawn",
  MemoryDataProvider:
    "data a source reads; what it changes shows through the source's rows or content",
  ModelPart:
    "a placed model's part: each mutation member's case is in test/modelParts.test.ts (\"… outside a tick wakes a sleeping loop\")",
  ModelAnimation:
    "a placed model's animation: each mutation member's case is in test/modelParts.test.ts (\"… outside a tick wakes a sleeping loop\"); rate and loop keep its time continuous, so they draw nothing until the clock moves",
  Viewer:
    "@cesium/ui: its setters write the engine's and its views' members above; each mutation member's case is in test/onDemandViewer.test.ts",
};

const { members } = await loadThreadProtocol();
const mutations = members.filter((row) => row.kind === "mutation");

describe("every public change that shows wakes the on-demand loop (CS-1775)", () => {
  it("each mutation member has a case, and each owner with one is covered", () => {
    const owners = [...new Set(mutations.map((row) => row.owner))].sort();
    expect(
      owners.filter((owner) => !(owner in CASES) && !(owner in ELSEWHERE)),
      "owners with mutation members and no cases or reason",
    ).toEqual([]);
    const missing = mutations
      .filter((row) => row.owner in CASES)
      .map((row) => `${row.owner}.${row.name}`)
      .filter((name) => {
        const [owner, member] = name.split(".") as [string, string];
        return !(member in CASES[owner]!);
      });
    expect(missing, "mutation members with no case").toEqual([]);
    const stale = Object.entries(CASES).flatMap(([owner, cases]) =>
      Object.keys(cases)
        .filter(
          (member) =>
            !mutations.some(
              (row) => row.owner === owner && row.name === member,
            ),
        )
        .map((member) => `${owner}.${member}`),
    );
    expect(stale, "cases for members that aren't mutations").toEqual([]);
  });

  let engine: Engine;
  let now = 0;
  let queue = new Map<number, FrameRequestCallback>();
  let nextHandle = 1;

  beforeEach(async () => {
    now = 1000;
    queue = new Map();
    nextHandle = 1;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const handle = nextHandle++;
      queue.set(handle, cb);
      return handle;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
      queue.delete(handle);
    });
    engine = await fakeEngine();
  });
  afterEach(() => {
    engine.stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Runs `n` display refreshes; returns the animation frame callbacks run. */
  async function ticks(n: number): Promise<number> {
    let ran = 0;
    for (let i = 0; i < n; i++) {
      now += 1000 / 60;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) {
        ran++;
        cb(now);
      }
      // Readbacks and loads resolve between ticks.
      await new Promise((resolve) => setImmediate(resolve));
    }
    return ran;
  }

  /** A started engine with one view and one post stage, settled. */
  async function settled(): Promise<Scene> {
    const stage = createPostStage({
      name: "pass",
      slot: "scene",
      kind: "look",
      label: "Pass (a look)",
      shader: `fn postStage(input: PostInput) -> vec4<f32> {
  return postColorAt(input.pixel);
}`,
    });
    const view = engine.addView({
      target: new OffscreenTarget(640, 360),
      world: engine.createWorld(),
      observer: { exposure: { ev100: 15 }, stages: [stage] },
    });
    view.camera.lookAt(v3.vec3(R, 0, 0), 0, -Math.PI / 2, 100);
    const points = new PointSource(engine, view.world!, {
      capacity: 8,
      origin: v3.vec3(R, 0, 0),
    });
    engine.start();
    await ticks(30);
    expect(queue.size, "settled: no tick asked for").toBe(0);
    return { engine, view, stage, points };
  }

  const rows = Object.entries(CASES).flatMap(([owner, cases]) =>
    Object.entries(cases).map(
      ([member, c]) => [`${owner}.${member}`, c] as const,
    ),
  );

  it.each(rows)("%s", async (_name, c) => {
    if ("elsewhere" in c) {
      expect(c.elsewhere.length).toBeGreaterThan(10);
      return;
    }
    const scene = await settled();
    const before = engine.stats.framesRendered;
    c.change(scene);
    if (c.draws === 1 && c.inPlace) {
      // Written in place: no setter saw it, so the case wakes the loop.
      expect(queue.size, "written in place: nothing woke the loop").toBe(0);
      engine.wake();
    }
    if (c.draws === 1) {
      expect(queue.size, "the change woke the loop").toBe(1);
    }
    const ran = await ticks(120);
    const drawn = engine.stats.framesRendered - before;
    expect(drawn, "views drawn").toBe(c.draws);
    if (c.draws === 1) {
      expect(ran, "ticks run").toBe(1);
    }
    expect(queue.size, "asleep again").toBe(0);
  });
});
