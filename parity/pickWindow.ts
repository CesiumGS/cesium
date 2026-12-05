// The pick window against the full-screen ID target (CS-1919;
// docs/design/pick-query-service.md, step 4a), on this GPU: one scene in two
// engines, the first made with the pick window's switch off (picks read the
// ID target, `featureId.msaa`), the second with it on (picks draw the
// window, render/view/pickDomain.ts), each picked at the same pixels.
//
// The scene, under a camera that looks straight down on a site: a ground, an
// opaque quad, lines, a billboard, a point set drawn as quads, a point set
// splatted (symbols under the splat size), an opaque stroke set and a
// translucent one, a blended quad, and a quad with a custom shader that lifts
// it and colors it. Each kind of draw has its own region of the image, so a
// row of the table reads one kind.
//
// What passes, for each sampled pixel, by the target's answers around it:
//
//   - inside a region the target names one draw at (the pixel and its eight
//     neighbors agree), the window names the same;
//   - along an edge (the neighbors disagree), the window names one of the
//     draws the target names there: the window is one sample at the pixel's
//     center, the target four, so an edge may fall either way;
//   - where a translucent draw lies (the blended quad, the translucent
//     strokes), the window names it and the target what lies behind it:
//     with the switch on, a translucent item is picked (the design's step
//     4a, test 4), where today's pick sees through it (`View.pick`).
import "../lab/harness.css";
import type { Harness } from "../lab/harness.ts";
import {
  Camera,
  CustomShader,
  Ellipsoid,
  Engine,
  MaterialFlags,
  OffscreenTarget,
  createBillboard,
  eastNorthUpToFixedFrame,
  fromDegrees,
  mat4,
  vec3,
  type MeshData,
  type View,
  type World,
} from "../packages/core/src/index.ts";
import { pickWindowSwitch } from "../packages/core/src/scene/pickWindow.ts";
import { PointSource } from "../packages/core/src/vector/PointSource.ts";
import {
  StrokeSet,
  type StrokeLine,
} from "../packages/core/src/vector/StrokeSet.ts";
import { VectorLayer } from "../packages/core/src/vector/VectorLayer.ts";
import type { VectorStyleDocument } from "../packages/core/src/vector/VectorStyle.ts";

const TEMPLATE = `
<h1>The pick window against the ID target</h1>
<p>
  One scene in two engines, picked at the same pixels: the first reads the
  full-screen ID target, the second, with the pick window's switch on, draws
  the window. Each kind of draw has its own region. The window must name what
  the target names, one of the draws along an edge, and the translucent draws
  the target sees through.
</p>
<div class="status">Run to check on this GPU.</div>
<table data-id="results"></table>`;

/** The view, px: square. */
const SIZE = 96;
/** The camera's height over the site, m, and tan(fov / 2). */
const EYE = 40;
const TAN = 0.5;
/** Every `STEP`th pixel in each direction is picked. */
const STEP = 2;
const SITE = fromDegrees(-75.6, 40.04, 0);
const READY_TIMEOUT = 30_000;
/** Picks asked at once. */
const BATCH = 48;

/** A region of the site, east (x) and north (y), m, and the draw kind in it. */
interface Region {
  readonly kind: string;
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  /** The height its draw stands at, m: perspective widens it on screen. */
  readonly z: number;
  /** Translucent: the window names it, the target what's behind. */
  readonly translucent?: boolean;
}

// The view covers ±20 m at the ground (EYE · TAN). Regions keep a margin
// apart so that a pixel's neighbors touch one kind at most.
const REGIONS: readonly Region[] = [
  { kind: "opaque quad", x: [-18, -8], y: [8, 18], z: 2 },
  { kind: "lines", x: [-5, 5], y: [8, 18], z: 1 },
  { kind: "billboard", x: [8, 18], y: [8, 18], z: 1 },
  { kind: "points", x: [-18, -8], y: [-5, 5], z: 1 },
  { kind: "splats", x: [-5, 5], y: [-5, 5], z: 1 },
  { kind: "opaque strokes", x: [8, 18], y: [-5, 5], z: 1 },
  {
    kind: "translucent strokes",
    x: [-18, -8],
    y: [-18, -8],
    z: 1,
    translucent: true,
  },
  { kind: "blended quad", x: [-5, 5], y: [-18, -8], z: 3, translucent: true },
  { kind: "custom shader", x: [8, 18], y: [-18, -8], z: 2.5 },
];

/**
 * The region whose draw a pixel may show, by where the pixel's ray meets the
 * ground (x, y, m): a draw z m up covers EYE / (EYE − z) times its extent
 * there, under a camera looking straight down. A meter's margin.
 */
const regionAt = (x: number, y: number) =>
  REGIONS.find((r) => {
    const k = EYE / (EYE - r.z);
    return (
      x >= r.x[0] * k - 1 &&
      x <= r.x[1] * k + 1 &&
      y >= r.y[0] * k - 1 &&
      y <= r.y[1] * k + 1
    );
  });

/** Quads facing up, at height z, in the site's east-north-up frame. */
function quads(
  rects: ReadonlyArray<{
    x: readonly [number, number];
    y: readonly [number, number];
    z: number;
  }>,
  features = false,
): MeshData {
  const positions: number[] = [];
  const indices: number[] = [];
  const featureIds: number[] = [];
  rects.forEach((q, i) => {
    const base = positions.length / 3;
    const [x0, x1] = q.x;
    const [y0, y1] = q.y;
    positions.push(x0, y0, q.z, x1, y0, q.z, x1, y1, q.z, x0, y1, q.z);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    featureIds.push(i, i, i, i);
  });
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(positions.map((_, i) => (i % 3 === 2 ? 1 : 0))),
    indices: Uint32Array.from(indices),
    ...(features && {
      featureIds: Uint32Array.from(featureIds),
      featureCount: rects.length,
    }),
  };
}

/** Lines along east at height z, one feature each. */
function lines(
  x: readonly [number, number],
  ys: readonly number[],
  z: number,
): MeshData {
  const positions: number[] = [];
  const featureIds: number[] = [];
  ys.forEach((y, i) => {
    positions.push(x[0], y, z, x[1], y, z);
    featureIds.push(i, i);
  });
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(positions.map((_, i) => (i % 3 === 2 ? 1 : 0))),
    indices: Uint32Array.from(
      positions.slice(0, positions.length / 3).map((_, i) => i),
    ),
    featureIds: Uint32Array.from(featureIds),
    featureCount: ys.length,
    topology: "line-list",
  };
}

const style = (pixels: number, color: string): VectorStyleDocument => ({
  resources: { full: { kind: "symbol", path: "M -1 -1 H 1 V 1 H -1 Z" } },
  layers: [{ shape: "full", size: `${pixels}px`, fill: { color } }],
});

/** A grid of points in a region, in the source's east-north-up frame, at height z. */
function grid(region: Region, n: number, z: number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      out.push(
        region.x[0] + ((i + 0.5) / n) * (region.x[1] - region.x[0]),
        region.y[0] + ((j + 0.5) / n) * (region.y[1] - region.y[0]),
        z,
        0,
      );
    }
  }
  return Float32Array.from(out);
}

const region = (kind: string) => REGIONS.find((r) => r.kind === kind)!;

const frame = () => new Promise((resolve) => setTimeout(resolve, 30));

/** One engine's scene, its view and what to free. */
interface Scene {
  engine: Engine;
  world: World;
  view: View;
  ready: () => boolean;
  dispose: () => void;
}

async function scene(on: boolean): Promise<Scene> {
  // Read once, when the engine's render context is made.
  pickWindowSwitch.on = on;
  let engine: Engine;
  try {
    engine = await Engine.create();
  } finally {
    pickWindowSwitch.on = false;
  }
  const world = engine.createWorld({
    maxDraws: 32,
    maxMaterials: 32,
    vertexBytes: 1 << 20,
    indexBytes: 1 << 20,
  });
  const ellipsoid = Ellipsoid.WGS84;
  const origin = ellipsoid.cartographicToCartesian(SITE, vec3.vec3());
  const enu = eastNorthUpToFixedFrame(origin, ellipsoid, mat4.mat4());
  const axis = (k: number) =>
    vec3.vec3(enu[4 * k]!, enu[4 * k + 1]!, enu[4 * k + 2]!);
  const [east, north, up] = [axis(0), axis(1), axis(2)];
  const at = (e: number, n: number, u: number) =>
    Float64Array.from(
      [0, 1, 2].map(
        (k) => origin[k]! + east[k]! * e + north[k]! * n + up[k]! * u,
      ),
    );
  const model = eastNorthUpToFixedFrame(origin, ellipsoid, mat4.mat4());
  mat4.setTranslation(model, vec3.vec3());
  const material = (gray: number, alpha = 1) =>
    world.addMaterial({
      baseColor: [gray, gray, gray, alpha],
      roughness: 0.8,
      ...(alpha < 1 && { flags: MaterialFlags.alphaBlend }),
    });

  world.addDraw({
    mesh: world.addMesh(quads([{ x: [-20, 20], y: [-20, 20], z: 0 }])),
    origin,
    model,
    material: material(0.25),
    name: "ground",
  });
  const r = (kind: string) => {
    const g = region(kind);
    return { x: g.x, y: g.y };
  };
  world.addDraw({
    mesh: world.addMesh(quads([{ ...r("opaque quad"), z: 2 }])),
    origin,
    model,
    material: material(0.6),
    name: "opaque quad",
  });
  const l = region("lines");
  world.addDraw({
    mesh: world.addMesh(lines(l.x, [9, 11, 13, 15, 17], 1)),
    origin,
    model,
    material: material(0.9),
    unlit: true,
    name: "lines",
  });
  const b = region("billboard");
  world.addDraw({
    mesh: world.addMesh(createBillboard()),
    origin: at((b.x[0] + b.x[1]) / 2, (b.y[0] + b.y[1]) / 2, 1),
    material: material(0.8),
    billboard: { size: 16 },
    name: "billboard",
  });
  // A quad, blended at half opacity, over the ground: its own features, so
  // a pick can name it.
  world.addDraw({
    mesh: world.addMesh(quads([{ ...r("blended quad"), z: 3 }], true)),
    origin,
    model,
    material: material(0.9, 0.5),
    name: "blended quad",
  });
  // Lifted 2 m and colored by its shader: the window draws the shader's
  // vertex stage, as the image does.
  const c = region("custom shader");
  world.addDraw({
    mesh: world.addMesh(quads([{ x: c.x, y: c.y, z: 0.5 }])),
    origin,
    model,
    material: material(0.5),
    name: "custom shader",
    shader: new CustomShader({
      label: "pickWindow.lift",
      vertex: `fn vertexMain(vsInput: VertexInput, vsOutput: ptr<function, VertexOutput>) {
  (*vsOutput).positionMC.z += 2.0;
}`,
      fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  (*material).baseColor = vec3f(0.9, 0.5, 0.1);
}`,
    }),
  });

  // Points as quads (14 px, past the splat size) and splatted (4 px).
  const sources: PointSource[] = [];
  const layers: VectorLayer[] = [];
  for (const [kind, pixels, color] of [
    ["points", 14, "#ff4040"],
    ["splats", 4, "#40c0ff"],
  ] as const) {
    const points = grid(region(kind), 3, 1);
    const source = new PointSource(engine, world, {
      capacity: points.length / 4,
      origin,
      delay: 0,
      clock: () => 0,
    });
    const layer = await VectorLayer.create(engine, world, {
      source,
      style: style(pixels, color),
      splatBelow: 6,
    });
    source.update(0, points);
    source.count = points.length / 4;
    sources.push(source);
    layers.push(layer);
  }

  // Strokes: an opaque set and a translucent one, three lines each.
  const strokes = (["opaque strokes", "translucent strokes"] as const).map(
    (kind) => {
      const g = region(kind);
      const set = new StrokeSet(engine, world, {
        capacity: 64,
        origin,
        style: {
          color: [1, 1, 0.3],
          opacity: kind === "opaque strokes" ? 1 : 0.5,
          width: 6,
          cap: "butt",
        },
        name: kind,
      });
      const ys = [g.y[0] + 2, (g.y[0] + g.y[1]) / 2, g.y[1] - 2];
      const lines: StrokeLine[] = ys.map((y) => ({
        positions: [...at(g.x[0], y, 1), ...at(g.x[1], y, 1)],
      }));
      set.setLines(lines);
      return set;
    },
  );

  const camera = new Camera();
  camera.fov = 2 * Math.atan(TAN);
  camera.near = 0.5;
  for (let k = 0; k < 3; k++) {
    camera.position[k] = origin[k]! + up[k]! * EYE;
    camera.direction[k] = -up[k]!;
    camera.up[k] = north[k]!;
    camera.right[k] = east[k]!;
  }
  camera.version++;
  const view = engine.addView({
    target: new OffscreenTarget(SIZE, SIZE),
    world,
    camera,
    background: "color",
    clearColor: [0.03, 0.04, 0.06],
    lighting: { environment: "procedural" },
  });
  return {
    engine,
    world,
    view,
    ready: () => world.ready() && strokes.every((s) => s.ready),
    dispose() {
      engine.removeView(view);
      strokes.forEach((s) => s.destroy());
      layers.forEach((layer) => layer.destroy());
      sources.forEach((s) => s.destroy());
      engine.worlds.splice(engine.worlds.indexOf(world), 1);
      world.destroy();
      engine.destroy();
    },
  };
}

async function settle(s: Scene): Promise<void> {
  const start = performance.now();
  s.engine.renderFrame();
  while (!s.ready()) {
    if (performance.now() - start > READY_TIMEOUT) {
      throw new Error(`the pipelines weren't ready after ${READY_TIMEOUT} ms`);
    }
    await frame();
    s.engine.renderFrame();
  }
  for (let i = 0; i < 4; i++) {
    s.engine.renderFrame();
    await frame();
  }
}

/** A pick's answer: the draw's name and the stable ID, or "sky". */
async function pickAll(
  s: Scene,
  pixels: ReadonlyArray<readonly [number, number]>,
  progress: (picked: number) => void,
): Promise<string[]> {
  const out: string[] = [];
  // A view holds at most 64 picks waiting, and settles the rest at once
  // (`MAX_PENDING_PICKS`, scene/query/picks/pickService.ts): a batch stays
  // under that.
  for (let i = 0; i < pixels.length; i += BATCH) {
    let resolved = 0;
    const batch = pixels.slice(i, i + BATCH).map(([x, y]) =>
      s.view.pick(x, y).then((p) => {
        resolved++;
        return p === undefined ? "sky" : `${p.name ?? "unnamed"} ${p.id}`;
      }),
    );
    const ticks = batch.length * 2 + 60;
    for (let k = 0; k < ticks && resolved < batch.length; k++) {
      s.engine.renderFrame();
      await frame();
    }
    if (resolved < batch.length) {
      throw new Error(
        `picks: ${resolved} of ${batch.length} resolved after ${ticks} ticks`,
      );
    }
    out.push(...(await Promise.all(batch)));
    progress(out.length);
  }
  return out;
}

interface Row {
  kind: string;
  pixels: number;
  passed: number;
  /** Pixels where the window named the kind's draw. */
  named: number;
  note: string;
}

let root: HTMLElement;

async function runPickWindow() {
  const status = root.querySelector<HTMLElement>(".status")!;
  // Every pixel: the window's are checked at every STEPth, against the
  // target's at them and their neighbors.
  const all: Array<[number, number]> = [];
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      all.push([px, py]);
    }
  }
  const sampled = all.filter(([x, y]) => x % STEP === 0 && y % STEP === 0);
  const answers: Record<"target" | "window", string[]> = {
    target: [],
    window: [],
  };
  const errors: string[] = [];
  for (const arm of ["target", "window"] as const) {
    status.textContent = `${arm}: building…`;
    const s = await scene(arm === "window");
    try {
      if (s.engine.ctx.pickWindow !== (arm === "window")) {
        throw new Error(`${arm}: the switch wasn't read`);
      }
      await settle(s);
      // The target's at every pixel (for the neighbors), the window's at
      // the sampled ones.
      const pixels = arm === "target" ? all : sampled;
      answers[arm] = await pickAll(s, pixels, (n) => {
        status.textContent = `${arm}: picked ${n} of ${pixels.length}…`;
      });
      errors.push(...s.engine.errors.map((e) => `${arm}: ${e.message}`));
    } finally {
      s.dispose();
    }
  }

  const target = (x: number, y: number) =>
    answers.target[
      Math.min(SIZE - 1, Math.max(0, y)) * SIZE +
        Math.min(SIZE - 1, Math.max(0, x))
    ]!;
  const rows = new Map<string, Row>();
  const failures: string[] = [];
  sampled.forEach(([px, py], i) => {
    const win = answers.window[i]!;
    // The pixel's center on the ground, m: where its region is.
    const gx = (((px + 0.5) / SIZE) * 2 - 1) * TAN * EYE;
    const gy = (1 - ((py + 0.5) / SIZE) * 2) * TAN * EYE;
    const r = regionAt(gx, gy);
    const kind = r?.kind ?? "ground";
    const around = new Set<string>();
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        around.add(target(px + dx, py + dy));
      }
    }
    const own = target(px, py);
    // The region's draw: anything but the ground or the sky (a point
    // set's picks carry its layer's name, not the region's).
    const named =
      r !== undefined && win !== "sky" && !win.startsWith("ground ");
    let ok: boolean;
    if (r?.translucent) {
      // The window names the translucent draw where the target names what
      // lies behind it (the ground), or both agree off it.
      ok = named
        ? own.startsWith("ground ") || around.has(win)
        : around.has(win);
    } else if (around.size === 1) {
      ok = win === own;
    } else {
      ok = around.has(win);
    }
    const row = rows.get(kind) ?? {
      kind,
      pixels: 0,
      passed: 0,
      named: 0,
      note: "",
    };
    row.pixels++;
    row.passed += ok ? 1 : 0;
    row.named += named ? 1 : 0;
    rows.set(kind, row);
    if (!ok && failures.length < 30) {
      failures.push(
        `${kind} (${px}, ${py}): window ${win}; target ${own}, around ${[...around].join(" | ")}`,
      );
    }
  });
  const table = [...rows.values()];
  for (const row of table) {
    row.note =
      REGIONS.find((r) => r.kind === row.kind)?.translucent === true
        ? "the window names it; the target, what lies behind"
        : row.kind === "ground"
          ? "between the regions"
          : "the window names what the target names";
  }
  // Each kind must be seen by the window at least once.
  const unseen = REGIONS.filter(
    (r) => (rows.get(r.kind)?.named ?? 0) === 0,
  ).map((r) => r.kind);
  if (unseen.length > 0) {
    failures.push(`never named by the window: ${unseen.join(", ")}`);
  }
  failures.push(...errors);
  const pass =
    failures.length === 0 && table.every((r) => r.passed === r.pixels);
  renderTable(table);
  status.textContent = pass
    ? `pass: ${sampled.length} pixels`
    : `fail: ${failures[0] ?? "a row failed"}`;
  return { pass, pixels: sampled.length, rows: table, failures };
}

function renderTable(rows: Row[]): void {
  const table = root.querySelector<HTMLTableElement>('[data-id="results"]')!;
  table.replaceChildren();
  const line = (cells: Array<string | number>, tag: "th" | "td") => {
    const tr = table.insertRow();
    for (const cell of cells) {
      const el = document.createElement(tag);
      el.textContent = String(cell);
      tr.append(el);
    }
  };
  line(["Kind", "Pixels", "Passed", "Window named it", "Note"], "th");
  for (const r of rows) {
    line([r.kind, r.pixels, r.passed, r.named, r.note], "td");
  }
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return { run: runPickWindow };
  },
};
