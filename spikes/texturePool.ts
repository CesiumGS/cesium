import type { Harness } from "../lab/harness.ts";

/**
 * CS-1743: what a pooled texture-reference allocator costs per sample
 * (docs/design/gpu-limits-and-capacities.md, "A pooled texture-reference
 * allocator"). A full-screen pass at 2560 × 1440 is cut into screen tiles,
 * each drawing one 256-texel slice with its mips, as globe imagery does.
 * The same slices are held several ways:
 *
 * - `one`: one `texture_2d_array`, `textureSample` (today's imagery).
 * - `oneGrad`: the same array, `textureSampleGrad` with derivatives taken
 *   once in uniform control flow (what a switch needs).
 * - `switch2`, `switch4`: the slices split over 2 or 4 arrays, a `switch`
 *   on the reference's array picking one `textureSampleGrad`. Neighboring
 *   tiles land in different arrays (`mixed`), or each array holds one band
 *   of the screen (`switch4Bands`).
 * - `all4`: 4 arrays, all sampled with `textureSample`, one kept (the
 *   naive way to stay in uniform control flow).
 * - `atlas`: 2048-texel layers of 8 × 8 slices each, one array,
 *   `textureSampleGrad` inside the slice's cell.
 * - `switch2Sample`, `switch4Sample`: the same with `textureSample`, the
 *   uniformity check off on the fetch function only
 *   (`@diagnostic(off, derivative_uniformity)` on its declaration). WGSL
 *   makes derivatives in non-uniform control flow indeterminate values. The
 *   choice is per tile, as it would be per draw, and no 2 × 2 quad spans two
 *   tiles, so every quad takes one branch.
 * - `atlasSample`: the atlas with `textureSample`. There is no branch, so it
 *   needs no diagnostic filter.
 *
 * `none` reads the reference and samples nothing: its time is the pass's
 * own, taken off the others. GPU time comes from timestamp queries (the
 * Lab's browser has them unquantized), or from the queue's completion where
 * the adapter has none. Synthetic data: noise slices, no network.
 */
const TEMPLATE = `
<h1>Pooled texture references: cost per sample</h1>
<p>
  A 2560 × 1440 pass of screen tiles, each sampling a 256-texel slice four
  times, with the slices in one array, split over 2 or 4 arrays behind a
  switch, sampled from all 4 arrays, or packed 64 to a layer in an atlas.
  GPU time per pass, and per sample above a pass that samples nothing.
</p>
<div class="status">Run to measure.</div>
<table data-id="results"></table>`;

let root: HTMLElement;
const $ = <T extends Element = HTMLElement>(id: string) =>
  root.querySelector<T>(`[data-id="${id}"]`)!;

const WIDTH = 2560;
const HEIGHT = 1440;
/** A slice's side, texels, and its mip levels. */
const SLICE = 256;
const SLICE_MIPS = 9;
/** Atlas layers: 8 × 8 slices of 256 texels, mips down to one texel a slice. */
const ATLAS = 2048;
const CELLS = ATLAS / SLICE;
/** Samples per pixel (imagery, its cross-fade and night lights read up to 3). */
const SAMPLES = 4;
/** Passes per timed command buffer, rounds timed, rounds thrown away first. */
const PASSES = 8;
const ROUNDS = 12;
const WARMUP = 3;
/** Screen tile sizes, pixels: tiles of a near view, and a steep warp's. */
const TILE_SIZES = [64, 16] as const;

type Variant =
  | "none"
  | "one"
  | "oneGrad"
  | "switch2"
  | "switch4"
  | "switch4Bands"
  | "all4"
  | "atlas"
  | "switch2Sample"
  | "switch4Sample"
  | "atlasSample";

/** How a variant holds its slices: arrays of 256-texel layers, or the atlas. */
interface Layout {
  readonly arrays: number;
  readonly atlas: boolean;
}

const LAYOUTS: ReadonlyArray<[Layout, readonly Variant[]]> = [
  [{ arrays: 1, atlas: false }, ["none", "one", "oneGrad"]],
  [{ arrays: 2, atlas: false }, ["switch2", "switch2Sample"]],
  [
    { arrays: 4, atlas: false },
    ["switch4", "switch4Bands", "all4", "switch4Sample"],
  ],
  [{ arrays: 1, atlas: true }, ["atlas", "atlasSample"]],
];

interface Row {
  variant: Variant;
  tilePx: number;
  /** GPU time of one pass, median over the rounds, ms. */
  passMs: number;
  /** Above `none`, per sample, ns. */
  nsPerSample: number;
  /** Its time above `none` over `one`'s. */
  overOne: number;
}

/** The fragment stage's fetch for a variant: `fetch(tref, st, dx, dy)`. */
function fetchCode(variant: Variant, layers: number): string {
  const last = `${layers - 1}u`;
  const layer = `min(tref & 0xffffffu, ${last})`;
  switch (variant) {
    case "none":
      return `fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  return vec4f(f32(tref & 255u) / 255.0, st, 1.0);
}`;
    case "one":
      return `fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  return textureSample(a0, slices, st, ${layer});
}`;
    case "oneGrad":
      return `fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  return textureSampleGrad(a0, slices, st, ${layer}, dx, dy);
}`;
    case "switch2":
    case "switch4":
    case "switch4Bands":
    case "switch2Sample":
    case "switch4Sample": {
      const n = variant.startsWith("switch2") ? 2 : 4;
      const sample = (k: number) =>
        variant.endsWith("Sample")
          ? `textureSample(a${k}, slices, st, layer)`
          : `textureSampleGrad(a${k}, slices, st, layer, dx, dy)`;
      const cases = Array.from({ length: n }, (_, k) =>
        k === n - 1
          ? `    default: { return ${sample(k)}; }`
          : `    case ${k}u: { return ${sample(k)}; }`,
      ).join("\n");
      // Only the textureSample switch needs the check off, and only here.
      const filter = variant.endsWith("Sample")
        ? "@diagnostic(off, derivative_uniformity) "
        : "";
      return `${filter}fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  let layer = ${layer};
  switch (tref >> 28u) {
${cases}
  }
}`;
    }
    case "all4":
      return `fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  let layer = ${layer};
  let c0 = textureSample(a0, slices, st, layer);
  let c1 = textureSample(a1, slices, st, layer);
  let c2 = textureSample(a2, slices, st, layer);
  let c3 = textureSample(a3, slices, st, layer);
  let k = tref >> 28u;
  return select(select(select(c3, c2, k == 2u), c1, k == 1u), c0, k == 0u);
}`;
    case "atlas":
      // The cell's texels only: clamped half a texel inside it at level 0.
      return `fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  let cell = vec2f(f32((tref >> 16u) & 255u), f32(tref >> 24u));
  let inside = clamp(st, vec2f(${0.5 / SLICE}), vec2f(${1 - 0.5 / SLICE}));
  let layer = min(tref & 0xffffu, ${last});
  return textureSampleGrad(a0, slices, (cell + inside) / ${CELLS}.0, layer, dx / ${CELLS}.0, dy / ${CELLS}.0);
}`;
    case "atlasSample":
      return `fn fetch(tref: u32, st: vec2f, dx: vec2f, dy: vec2f) -> vec4f {
  let cell = vec2f(f32((tref >> 16u) & 255u), f32(tref >> 24u));
  let inside = clamp(st, vec2f(${0.5 / SLICE}), vec2f(${1 - 0.5 / SLICE}));
  let layer = min(tref & 0xffffu, ${last});
  return textureSample(a0, slices, (cell + inside) / ${CELLS}.0, layer);
}`;
  }
}

function shader(variant: Variant, layout: Layout, layers: number): string {
  const arrays = variant === "none" ? 0 : layout.arrays;
  const bindings = Array.from(
    { length: arrays },
    (_, k) => `@group(0) @binding(${3 + k}) var a${k}: texture_2d_array<f32>;`,
  ).join("\n");
  return `struct Params { tilesX: u32, tilesY: u32, tilePx: f32, refs: u32 }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> refs: array<u32>;
${arrays > 0 ? "@group(0) @binding(2) var slices: sampler;" : ""}
${bindings}

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

${fetchCode(variant, layers)}

const SAMPLES = ${SAMPLES}u;

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  // Tiles are an even number of pixels, so no 2 × 2 quad straddles two.
  let t = pos.xy / params.tilePx;
  let tile = vec2u(t);
  let index = min(tile.y * params.tilesX + tile.x, params.refs - 1u);
  let tref = refs[index];
  let uv = t - vec2f(tile);
  // Derivatives in uniform control flow, for the explicit-gradient fetches.
  let dx = dpdx(t) * 0.9;
  let dy = dpdy(t) * 0.9;
  var sum = vec4f(0.0);
  for (var s = 0u; s < SAMPLES; s++) {
    sum += fetch(tref, uv * 0.9 + vec2f(0.025 * f32(s)), dx, dy);
  }
  return sum / f32(SAMPLES);
}`;
}

/** Deterministic noise, so no two texels or levels match. */
function noise(bytes: number, seed: number): Uint8Array {
  const out = new Uint8Array(bytes);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < bytes; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 255;
  }
  return out;
}

/** A slice's levels: noise, level 0 first. */
const LEVELS = Array.from({ length: SLICE_MIPS }, (_, level) => {
  const side = SLICE >> level;
  return { side, data: noise(side * side * 4, 0x9e3779b9 + level) };
});

function makeArrays(
  device: GPUDevice,
  layout: Layout,
  slices: number,
): { textures: GPUTexture[]; layers: number } {
  if (layout.atlas) {
    const layers = Math.ceil(slices / (CELLS * CELLS));
    const texture = device.createTexture({
      label: "texturePool.atlas",
      size: [ATLAS, ATLAS, layers],
      mipLevelCount: SLICE_MIPS,
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    for (let slice = 0; slice < slices; slice++) {
      const cell = slice % (CELLS * CELLS);
      const cx = cell % CELLS;
      const cy = Math.floor(cell / CELLS);
      LEVELS.forEach(({ side, data }, level) => {
        device.queue.writeTexture(
          {
            texture,
            mipLevel: level,
            origin: [cx * side, cy * side, Math.floor(slice / (CELLS * CELLS))],
          },
          data,
          { bytesPerRow: side * 4, rowsPerImage: side },
          [side, side, 1],
        );
      });
    }
    return { textures: [texture], layers };
  }
  const layers = slices / layout.arrays;
  const textures = Array.from({ length: layout.arrays }, (_, k) => {
    const texture = device.createTexture({
      label: `texturePool.array${k}`,
      size: [SLICE, SLICE, layers],
      mipLevelCount: SLICE_MIPS,
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    for (let layer = 0; layer < layers; layer++) {
      LEVELS.forEach(({ side, data }, level) => {
        device.queue.writeTexture(
          { texture, mipLevel: level, origin: [0, 0, layer] },
          data,
          { bytesPerRow: side * 4, rowsPerImage: side },
          [side, side, 1],
        );
      });
    }
    return texture;
  });
  return { textures, layers };
}

/**
 * Each screen tile's reference. Tile `i` draws slice `hash(i) % slices`:
 * neighboring tiles hold unrelated slices, as a pool's LRU leaves them.
 */
function references(
  variant: Variant,
  layout: Layout,
  slices: number,
  tilesX: number,
  tilesY: number,
): Uint32Array {
  const refs = new Uint32Array(tilesX * tilesY);
  for (let i = 0; i < refs.length; i++) {
    const slice = Math.imul(i, 2654435761) >>> 0;
    const s = slice % slices;
    if (layout.atlas) {
      const cell = s % (CELLS * CELLS);
      refs[i] =
        (Math.floor(s / (CELLS * CELLS)) |
          ((cell % CELLS) << 16) |
          (Math.floor(cell / CELLS) << 24)) >>>
        0;
      continue;
    }
    const n = layout.arrays;
    const array =
      variant === "switch4Bands"
        ? Math.min(n - 1, Math.floor((Math.floor(i / tilesX) * n) / tilesY))
        : s % n;
    refs[i] = ((array << 28) | Math.floor(s / n)) >>> 0;
  }
  return refs;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

let stopped = false;

async function runTexturePool(): Promise<{
  adapter: string;
  timestamps: boolean;
  slices: number;
  rows: Row[];
}> {
  stopped = false;
  const status = root.querySelector(".status")!;
  status.textContent = "measuring…";
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    throw new Error("No WebGPU adapter.");
  }
  const timestamps = adapter.features.has("timestamp-query");
  // Distinct slices: as many as one array holds here, at most 576 (a
  // steep warp's screenful of 64-pixel tiles), whole atlas layers.
  const slices =
    Math.floor(Math.min(576, adapter.limits.maxTextureArrayLayers) / 64) * 64;
  const device = await adapter.requestDevice({
    requiredFeatures: timestamps ? ["timestamp-query"] : [],
    requiredLimits: { maxTextureArrayLayers: slices },
  });
  const rows: Row[] = [];
  // The device goes on every path, a failed or stopped run included.
  try {
    device.pushErrorScope("validation");
    const target = device.createTexture({
      label: "texturePool.target",
      size: [WIDTH, HEIGHT],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const view = target.createView();
    const sampler = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "linear",
    });
    const query = timestamps
      ? device.createQuerySet({ type: "timestamp", count: 2 })
      : undefined;
    const resolve = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const read = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const params = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    /** One timed command buffer of `PASSES` passes: GPU ms per pass. */
    async function time(
      pipeline: GPURenderPipeline,
      group: GPUBindGroup,
    ): Promise<number> {
      const encoder = device.createCommandEncoder();
      for (let p = 0; p < PASSES; p++) {
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view,
              loadOp: "clear",
              storeOp: "store",
              clearValue: [0, 0, 0, 1],
            },
          ],
          // Only the first pass's start and the last pass's end are stamped.
          ...(query && (p === 0 || p === PASSES - 1)
            ? {
                timestampWrites: {
                  querySet: query,
                  ...(p === 0 ? { beginningOfPassWriteIndex: 0 } : {}),
                  ...(p === PASSES - 1 ? { endOfPassWriteIndex: 1 } : {}),
                },
              }
            : {}),
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(3);
        pass.end();
      }
      if (query) {
        encoder.resolveQuerySet(query, 0, 2, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, read, 0, 16);
      }
      const start = performance.now();
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      const wall = performance.now() - start;
      if (!query) {
        return wall / PASSES;
      }
      await read.mapAsync(GPUMapMode.READ);
      const [begin, end] = new BigInt64Array(read.getMappedRange());
      read.unmap();
      return Number(end! - begin!) / 1e6 / PASSES;
    }

    for (const [layout, variants] of LAYOUTS) {
      const { textures, layers } = makeArrays(device, layout, slices);
      await device.queue.onSubmittedWorkDone();
      for (const variant of variants) {
        const module = device.createShaderModule({
          label: `texturePool.${variant}`,
          code: shader(variant, layout, layers),
        });
        const pipeline = await device.createRenderPipelineAsync({
          label: `texturePool.${variant}`,
          layout: "auto",
          vertex: { module, entryPoint: "vs" },
          fragment: {
            module,
            entryPoint: "fs",
            targets: [{ format: "rgba8unorm" }],
          },
          primitive: { topology: "triangle-list" },
        });
        for (const tilePx of TILE_SIZES) {
          if (stopped) {
            throw new Error("stopped");
          }
          const tilesX = Math.ceil(WIDTH / tilePx);
          const tilesY = Math.ceil(HEIGHT / tilePx);
          const refs = references(variant, layout, slices, tilesX, tilesY);
          const refBuffer = device.createBuffer({
            size: refs.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(refBuffer, 0, refs);
          const p = new ArrayBuffer(16);
          new Uint32Array(p).set([tilesX, tilesY, 0, refs.length]);
          new Float32Array(p)[2] = tilePx;
          device.queue.writeBuffer(params, 0, p);
          const entries: GPUBindGroupEntry[] = [
            { binding: 0, resource: { buffer: params } },
            { binding: 1, resource: { buffer: refBuffer } },
          ];
          if (variant !== "none") {
            entries.push({ binding: 2, resource: sampler });
            textures.forEach((texture, k) =>
              entries.push({
                binding: 3 + k,
                resource: texture.createView({ dimension: "2d-array" }),
              }),
            );
          }
          const group = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries,
          });
          const times: number[] = [];
          for (let r = 0; r < WARMUP + ROUNDS; r++) {
            const ms = await time(pipeline, group);
            if (r >= WARMUP) {
              times.push(ms);
            }
          }
          rows.push({
            variant,
            tilePx,
            passMs: median(times),
            nsPerSample: 0,
            overOne: 0,
          });
          refBuffer.destroy();
        }
      }
      for (const texture of textures) {
        texture.destroy();
      }
    }
    const error = await device.popErrorScope();
    if (error) {
      throw new Error(`texturePool: ${error.message}`);
    }
  } finally {
    device.destroy();
  }

  const samples = WIDTH * HEIGHT * SAMPLES;
  for (const row of rows) {
    const none = rows.find(
      (r) => r.variant === "none" && r.tilePx === row.tilePx,
    )!;
    const one = rows.find(
      (r) => r.variant === "one" && r.tilePx === row.tilePx,
    )!;
    row.nsPerSample = ((row.passMs - none.passMs) * 1e6) / samples;
    row.overOne =
      (row.passMs - none.passMs) / Math.max(1e-9, one.passMs - none.passMs);
  }
  const info = adapter.info;
  status.textContent = "done";
  $("results").innerHTML =
    `<tr><th>variant</th><th>tile, px</th><th>GPU per pass</th><th>per sample</th><th>over one</th></tr>${rows
      .map(
        (r) =>
          `<tr><td>${r.variant}</td><td>${r.tilePx}</td><td>${r.passMs.toFixed(3)} ms</td>` +
          `<td>${r.nsPerSample.toFixed(4)} ns</td><td>${r.overOne.toFixed(2)}×</td></tr>`,
      )
      .join("")}`;
  return {
    adapter: `${info.vendor} ${info.architecture}`,
    timestamps,
    slices,
    rows,
  };
}

/**
 * The run, with a failure returned as `{ error }` rather than thrown, so the
 * Lab's runner records it and ends (and lets the GPU lock go) at once.
 */
async function runSafely(): Promise<unknown> {
  try {
    return await runTexturePool();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    root.querySelector(".status")!.textContent = `error: ${message}`;
    return { error: message };
  }
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return {
      run: runSafely,
      dispose: () => {
        stopped = true;
      },
    };
  },
};
