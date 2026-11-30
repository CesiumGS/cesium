import {
  Camera,
  Ellipsoid,
  Engine,
  OffscreenTarget,
  eastNorthUpToFixedFrame,
  fromDegrees,
  mat4,
  vec3,
  type World,
} from "../packages/core/src/index.ts";
import {
  StrokeSet,
  type StrokeLine,
} from "../packages/core/src/vector/StrokeSet.ts";
import type { StrokeStyle } from "../packages/core/src/vector/StrokeCuller.ts";
import type { Harness } from "../lab/harness.ts";

const TEMPLATE = `
<h1>Strokes: joins, caps and blending once</h1>
<p>
  Wide lines on the vector path's stroke kind (docs/design/vector-drawing.md,
  section 4.2; CS-261, V2), seen from straight above on the bare ellipsoid, so
  the image holds only the strokes and a flat background. Three cases. A
  translucent hairpin, whose two segments overlap along most of their length
  and whose pieces (bodies, fills, fans) overlap at the tip: every pixel
  inside it must hold one value, which is blending once per pixel. A
  translucent cased stroke: a wide dark casing, and over it a narrower light
  center line, each its own draw with its own layer: the line shows over the
  casing (it doesn't hide it, and the casing doesn't hide it), each blended
  once along all its segments. An opaque stroke of a set width in pixels.
  Click a row to see its image.
</p>
<div class="status">Run to render every case.</div>
<div class="images">
  <figure>
    <figcaption>The case</figcaption>
    <canvas class="out" data-id="image"></canvas>
  </figure>
</div>
<table data-id="results"></table>`;

let root: HTMLElement;
const $ = <T extends Element = HTMLElement>(id: string) =>
  root.querySelector<T>(`[data-id="${id}"]`)!;

const WIDTH = 640;
const HEIGHT = 400;
const deg = Math.PI / 180;
const SITE = fromDegrees(-75.1652, 39.9526, 0);
const BACKGROUND: [number, number, number] = [0.25, 0.25, 0.25];

interface Draw {
  /** East, north meters at the site, a line's vertices. */
  lines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  style: StrokeStyle;
}

interface Case {
  name: string;
  draws: Draw[];
  /** Checks the image: what it measured, and whether it passes. */
  check: (image: ImageData) => { measured: string; pass: boolean };
}

const px = (
  image: ImageData,
  x: number,
  y: number,
): [number, number, number] => {
  const i = (y * image.width + x) * 4;
  return [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!];
};
const sum = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;
const spread = (colors: ReadonlyArray<readonly number[]>): number =>
  Math.max(
    0,
    ...[0, 1, 2].map(
      (c) =>
        Math.max(...colors.map((v) => v[c]!)) -
        Math.min(...colors.map((v) => v[c]!)),
    ),
  );

/**
 * The pixels that differ from the background, eroded by `by` pixels: the
 * stroke's interior, with its antialiased edge left out.
 */
function interior(
  image: ImageData,
  by: number,
): Array<[number, number, number]> {
  const bg = px(image, 2, 2);
  const inside = new Uint8Array(image.width * image.height);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const c = px(image, x, y);
      inside[y * image.width + x] =
        Math.abs(c[0] - bg[0]) +
          Math.abs(c[1] - bg[1]) +
          Math.abs(c[2] - bg[2]) >
        8
          ? 1
          : 0;
    }
  }
  const out: Array<[number, number, number]> = [];
  for (let y = by; y < image.height - by; y++) {
    for (let x = by; x < image.width - by; x++) {
      let all = true;
      for (let dy = -by; dy <= by && all; dy++) {
        for (let dx = -by; dx <= by; dx++) {
          if (!inside[(y + dy) * image.width + x + dx]) {
            all = false;
            break;
          }
        }
      }
      if (all) {
        out.push(px(image, x, y));
      }
    }
  }
  return out;
}

const CASES: Case[] = [
  {
    name: "translucent hairpin, blended once",
    draws: [
      {
        // A turn of about 175 degrees at the tip: its inner cut would reach
        // well past the segments, so neither end is cut and the bodies overlap.
        lines: [
          [
            [-40, -3],
            [30, 0],
            [-40, 3],
          ],
        ],
        style: {
          color: [0.9, 0.2, 0.1],
          opacity: 0.5,
          width: 44,
          join: "round",
          cap: "round",
        },
      },
    ],
    check(image) {
      const inner = interior(image, 3);
      const s = spread(inner);
      return {
        measured: `${inner.length} interior pixels, spread ${s}`,
        pass: inner.length >= 800 && s <= 3,
      };
    },
  },
  {
    name: "translucent cased stroke with its center line",
    draws: [
      {
        lines: [
          [
            [-60, 0],
            [-20, 0],
            [20, 0],
            [60, 0],
          ],
        ],
        style: { color: [0, 0, 0], opacity: 0.5, width: 30, cap: "butt" },
      },
      {
        lines: [
          [
            [-60, 0],
            [-20, 0],
            [20, 0],
            [60, 0],
          ],
        ],
        style: { color: [1, 1, 1], opacity: 0.5, width: 10, cap: "butt" },
      },
    ],
    check(image) {
      const y = HEIGHT / 2;
      const x = WIDTH / 2;
      // The center line along its segments and across its joins.
      const along = [-100, -60, -20, 0, 20, 60, 100].map((d) =>
        px(image, x + d, y),
      );
      const casing = [-100, -60, -20, 0, 20, 60, 100].map((d) =>
        px(image, x + d, y + 11),
      );
      const bg = px(image, x, y + 40);
      const line = along[3]!;
      const caseOnly = casing[3]!;
      const s = Math.max(spread(along), spread(casing));
      // The casing darkens the background; the line over it is lighter.
      const pass =
        s <= 3 &&
        sum(caseOnly) < sum(bg) - 20 &&
        sum(line) > sum(caseOnly) + 20;
      return {
        measured: `line ${line.join(",")}, casing ${caseOnly.join(",")}, background ${bg.join(",")}, spread along ${s}`,
        pass,
      };
    },
  },
  {
    name: "opaque stroke, 10 pixels wide",
    draws: [
      {
        lines: [
          [
            [-60, 0],
            [60, 0],
          ],
        ],
        style: { color: [1, 1, 1], opacity: 1, width: 10, cap: "butt" },
      },
    ],
    check(image) {
      const x = WIDTH / 2;
      const bg = px(image, x, 20);
      const levels = Array.from({ length: HEIGHT }, (_, y) =>
        Math.abs(sum(px(image, x, y)) - sum(bg)),
      );
      const top = Math.max(...levels);
      // Pixels past the middle of the stroke's own level count by their coverage.
      const width = levels.reduce((a, l) => a + Math.min(1, l / top), 0);
      return {
        measured: `${width.toFixed(2)} pixels across`,
        pass: top > 60 && Math.abs(width - 10) <= 1.5,
      };
    },
  },
];

const frame = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Adds a case's strokes to a world, from the site, east and north in meters. */
function build(engine: Engine, world: World, scene: Case): StrokeSet[] {
  const ellipsoid = Ellipsoid.WGS84;
  const origin = ellipsoid.cartographicToCartesian(SITE, vec3.vec3());
  const enu = eastNorthUpToFixedFrame(origin, ellipsoid, mat4.mat4());
  const at = (e: number, n: number): [number, number, number] => [
    origin[0]! + enu[0]! * e + enu[4]! * n,
    origin[1]! + enu[1]! * e + enu[5]! * n,
    origin[2]! + enu[2]! * e + enu[6]! * n,
  ];
  return scene.draws.map((draw, i) => {
    const set = new StrokeSet(engine, world, {
      capacity: 256,
      origin,
      style: draw.style,
      name: `${scene.name} ${i}`,
    });
    const lines: StrokeLine[] = draw.lines.map((line) => ({
      positions: line.flatMap(([e, n]) => at(e, n)),
    }));
    set.setLines(lines);
    return set;
  });
}

async function render(
  engine: Engine,
  target: OffscreenTarget,
  scene: Case,
): Promise<ImageData> {
  const world = engine.createWorld({
    maxDraws: 16,
    maxMaterials: 16,
    vertexBytes: 1 << 20,
    indexBytes: 1 << 20,
  });
  const sets = build(engine, world, scene);
  const camera = new Camera();
  camera.near = 0.1;
  const center = Ellipsoid.WGS84.cartographicToCartesian(SITE, vec3.vec3());
  // Straight down (just short of it, so north is up the image).
  camera.lookAt(center, 0, -89.9 * deg, 100);
  const view = engine.addView({
    target,
    world,
    camera,
    background: "color",
    clearColor: BACKGROUND,
    lighting: { environment: "procedural" },
  });
  try {
    // The stroke pipelines are made in the background: a few frames, until
    // they are, and one more for the image.
    for (let i = 0; i < 60 && !sets.every((s) => s.ready); i++) {
      engine.renderFrame();
      await frame();
    }
    for (let i = 0; i < 4; i++) {
      engine.renderFrame();
      await frame();
    }
    return new ImageData(await target.read(), WIDTH, HEIGHT);
  } finally {
    engine.removeView(view);
    engine.worlds.splice(engine.worlds.indexOf(world), 1);
    for (const set of sets) {
      set.destroy();
    }
    world.destroy();
  }
}

interface Row {
  scene: string;
  measured: string;
  pass: boolean;
}

let lastImages: ImageData[] = [];

function show(image: ImageData): void {
  const canvas = $<HTMLCanvasElement>("image");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
}

function renderTable(rows: Row[]): void {
  const table = $("results");
  const line = (cells: string[], tag: "th" | "td") => {
    const tr = document.createElement("tr");
    for (const text of cells) {
      tr.appendChild(document.createElement(tag)).textContent = text;
    }
    return tr;
  };
  const trs = rows.map((r) =>
    line([r.scene, r.measured, r.pass ? "yes" : "NO"], "td"),
  );
  table.replaceChildren(line(["Case", "Measured", "Pass"], "th"), ...trs);
  trs.forEach((tr, i) => {
    tr.classList.add("row");
    tr.addEventListener("click", () => {
      table.querySelector("tr.selected")?.classList.remove("selected");
      tr.classList.add("selected");
      if (lastImages[i]) {
        show(lastImages[i]!);
      }
    });
  });
}

/** `?case=0,2`: those cases alone. */
function chosen(): Case[] {
  const only = new URLSearchParams(location.search).get("case")?.split(",");
  return only ? CASES.filter((_, i) => only.includes(String(i))) : CASES;
}

async function runStrokes(): Promise<Row[]> {
  const status = root.querySelector(".status")!;
  const engine = await Engine.create();
  const target = new OffscreenTarget(WIDTH, HEIGHT);
  const rows: Row[] = [];
  lastImages = [];
  for (const scene of chosen()) {
    status.textContent = `${scene.name}…`;
    const image = await render(engine, target, scene);
    const result = scene.check(image);
    rows.push({ scene: scene.name, ...result });
    lastImages.push(image);
    renderTable(rows);
  }
  if (lastImages.length) {
    show(lastImages[0]!);
  }
  // The stencil form of blending once needs a depth-stencil format the scene
  // doesn't have: say whether this device has it, for the measurement.
  const stencil = engine.gpu.adapter.features.has("depth32float-stencil8");
  rows.push({
    scene: "device",
    measured: `depth32float-stencil8: the adapter ${stencil ? "offers it" : "does not offer it"}; the engine requests none of the optional depth-stencil formats`,
    pass: true,
  });
  renderTable(rows);
  status.textContent = `Done: ${rows.filter((r) => r.pass).length} of ${rows.length} pass.`;
  target.destroy();
  engine.destroy();
  return rows;
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return { run: runStrokes };
  },
};
