// CS-32's Lab page (`dyno lab shaderRoute`): the build-time route's output
// drawn on both APIs from the same inputs.
//
// Every route in generated/ (build.mjs) is one WGSL module per entry point,
// written by slangc, and naga's GLSL ES 3.00 for each, written twice: for a
// WebGL 2 renderer with EXT_clip_control (upper left, zero to one) and with
// naga's ADJUST_COORDINATE_SPACE for one without. The page draws each case
// on WebGPU from the WGSL and on WebGL 2 from the GLSL, into RGBA32F targets
// with the same uniforms, textures and vertices, reads both back and
// compares them value by value. The GLSL is bound only from naga's
// reflection in the manifests (block and combined-sampler names by WGSL
// group and binding), as a renderer would.
//
// Then the costs a WebGL 2 view pays for this route at run time: compiling
// and linking each program, against creating the same WebGPU pipeline.
// Each repetition's source carries a unique comment, so no cache keyed on the
// source text answers.
//
// Throwaway; nothing in packages/ imports it.
import "../../lab/harness.css";
import type { Harness } from "../../lab/harness.ts";
import skyReflection from "../../packages/core/src/shaders/generated/sky.json";

const FILES = import.meta.glob("./generated/*", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const file = (name: string): string => {
  const text = FILES[`./generated/${name}`];
  if (text === undefined) {
    throw new Error(`generated/${name} is missing: run build.mjs`);
  }
  return text;
};

// --- the manifests (build.mjs) ---------------------------------------------------

interface Binding {
  name: string;
  group: number;
  binding: number;
}
interface Variant {
  file?: string;
  error?: string;
  textures?: { glsl: string; texture: Binding; sampler: Binding | null }[];
  uniforms?: { glsl: string; global: Binding }[];
}
interface EntryManifest {
  entry: string;
  stage: "vertex" | "fragment";
  wgsl: string;
  clipControl: Variant;
  adjusted: Variant;
}
interface RouteManifest {
  name: string;
  source: string;
  probe: boolean;
  entries: EntryManifest[];
}
const ROUTES: Record<string, RouteManifest> = Object.fromEntries(
  (JSON.parse(file("index.json")) as { routes: string[] }).routes.map(
    (name) => [name, JSON.parse(file(`${name}.json`)) as RouteManifest],
  ),
);
type VariantName = "clipControl" | "adjusted";
const routeOf = (name: string): RouteManifest => {
  const route = ROUTES[name];
  if (!route) {
    throw new Error(`no route ${name} in generated/index.json`);
  }
  return route;
};

// --- the cases ---------------------------------------------------------------------

type Resource =
  | { kind: "uniform"; data: ArrayBuffer }
  | {
      kind: "texture";
      dim: "2d" | "3d";
      format: "rgba16float" | "rgba8unorm" | "rgba32uint";
      size: [number, number, number];
      data: Uint16Array | Uint8Array | Uint32Array;
    }
  | {
      kind: "sampler";
      filter: "linear" | "nearest";
      address: "clamp-to-edge" | "repeat";
    };

interface Attribute {
  location: number;
  format: "float32x2" | "float32x3" | "uint32";
  data: Float32Array | Uint32Array;
}

interface Case {
  label: string;
  route: string;
  width: number;
  height: number;
  /** By `group:binding`, as WGSL declares them. */
  resources: Record<string, Resource>;
  attributes: Attribute[];
  vertexCount: number;
  instanceCount: number;
  /** Whether the shader reads its facing, so both front-face settings are tried. */
  facing?: boolean;
  /** The largest difference accepted: absolute, or relative to the WebGPU value. */
  tolerance: { abs: number; rel: number };
  /** What a probe is expected to show; the three entry points expect a match. */
  expect: "match" | "mismatch" | "no-compile";
}

/** IEEE half-precision bits of a float (round to nearest). */
function half(value: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  const x = view.getUint32(0);
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127 + 15;
  const mant = x & 0x7fffff;
  if (exp <= 0) {
    return sign;
  }
  if (exp >= 31) {
    return sign | 0x7c00;
  }
  const rounded = (exp << 10) | (mant >>> 13);
  return sign | (rounded + ((mant >>> 12) & 1));
}

function halfTexture(
  size: [number, number, number],
  texel: (
    x: number,
    y: number,
    z: number,
  ) => readonly [number, number, number, number],
): Resource {
  const [w, h, d] = size;
  const data = new Uint16Array(w * h * d * 4);
  for (let z = 0; z < d; z++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = texel(x, y, z);
        const at = ((z * h + y) * w + x) * 4;
        v.forEach((value, c) => {
          data[at + c] = half(value);
        });
      }
    }
  }
  return {
    kind: "texture",
    dim: d > 1 ? "3d" : "2d",
    format: "rgba16float",
    size,
    data,
  };
}

/** A column-major 4 × 4 matrix as Slang's std140 storage holds it (one column per vec4). */
function columns4(m: number[][]): number[] {
  return [0, 1, 2, 3].flatMap((c) => m.map((row) => row[c] ?? 0));
}

/** The minimal surface: a lit, textured quad of four features (one hidden) and a back-facing triangle. */
function surfaceCase(): Case {
  const frame = new ArrayBuffer(240);
  const f = new Float32Array(frame);
  const u = new Uint32Array(frame);
  const angle = (15 * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const viewProjection = [
    [0.8, 0, 0, 0],
    [0, 0.8, 0, 0],
    [0, 0, 0.5, 0.5],
    [0, 0, 0, 1],
  ];
  const model = [
    [c, -s, 0, 0],
    [s, c, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  f.set(columns4(viewProjection), 0);
  f.set(columns4(model), 16);
  // normalMatrix (float3x3): three columns, each padded to 16 bytes.
  f.set([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0], 32);
  // uvTransform (float3x2, rows (sx, 0), (0, sy), (tx, ty)): two columns of three.
  f.set([2, 0, 0.1, 0, 0, 2, 0.2, 0], 44);
  const light = [0.3, 0.4, 0.866];
  f.set(light, 52);
  f[55] = 1.25; // exposure
  u[56] = 4; // recordsWidth
  u[57] = 6; // featureCount
  // Records: 4 × 2 RGBA32UI, x the color (RGBA8), y flags (bit 0 hidden).
  const records = new Uint32Array(4 * 2 * 4);
  const colors = [
    0xff3080e0, 0xff40c060, 0xff2020ff, 0xffe0e0e0, 0x80ff8000, 0xff00ffff,
  ];
  colors.forEach((color, i) => {
    records[i * 4] = color;
    records[i * 4 + 1] = i === 2 ? 1 : 0;
  });
  // Base color: an 8 × 8 checker, RGBA8.
  const base = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const on = (x + y) % 2 === 0;
      base.set(
        on ? [255, 255, 255, 255] : [120, 140, 200, 255],
        (y * 8 + x) * 4,
      );
    }
  }
  // Four quads (features 0, 1, 2 hidden, 3) in a 2 × 2 grid, counterclockwise;
  // and one clockwise triangle (feature 4: its back is drawn).
  const positions: number[] = [];
  const uvs: number[] = [];
  const features: number[] = [];
  const quad = (x0: number, y0: number, feature: number) => {
    const corners: [number, number][] = [
      [x0, y0],
      [x0 + 0.9, y0],
      [x0 + 0.9, y0 + 0.9],
      [x0, y0],
      [x0 + 0.9, y0 + 0.9],
      [x0, y0 + 0.9],
    ];
    for (const [x, y] of corners) {
      positions.push(x, y, 0);
      uvs.push((x - x0) / 0.9, (y - y0) / 0.9);
      features.push(feature);
    }
  };
  quad(-0.95, 0.05, 0);
  quad(0.05, 0.05, 1);
  quad(-0.95, -0.95, 2);
  quad(0.05, -0.95, 3);
  const triangle: [number, number][] = [
    [-0.3, -0.3],
    [0.0, 0.3],
    [0.3, -0.3],
  ];
  for (const [x, y] of triangle) {
    positions.push(x, y, -0.2);
    uvs.push(x + 0.5, y + 0.5);
    features.push(4);
  }
  const count = features.length;
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    normals.set([0, 0, 1], i * 3);
  }
  return {
    label: "surface",
    route: "surface",
    width: 64,
    height: 64,
    resources: {
      "0:0": { kind: "uniform", data: frame },
      "0:1": {
        kind: "texture",
        dim: "2d",
        format: "rgba32uint",
        size: [4, 2, 1],
        data: records,
      },
      "0:2": {
        kind: "texture",
        dim: "2d",
        format: "rgba8unorm",
        size: [8, 8, 1],
        data: base,
      },
      "0:3": { kind: "sampler", filter: "linear", address: "repeat" },
    },
    attributes: [
      { location: 0, format: "float32x3", data: new Float32Array(positions) },
      { location: 1, format: "float32x3", data: normals },
      { location: 2, format: "float32x2", data: new Float32Array(uvs) },
      { location: 3, format: "uint32", data: new Uint32Array(features) },
    ],
    vertexCount: count,
    instanceCount: 1,
    facing: true,
    tolerance: { abs: 1 / 255, rel: 0 },
    expect: "match",
  };
}

/** The engine's present pass, with one tone curve, encoding and exposure mode. */
function presentCase(toneMapping: number, encoding: number, eye: number): Case {
  const w = 64;
  const h = 64;
  const params = new ArrayBuffer(48);
  const f = new Float32Array(params);
  const u = new Uint32Array(params);
  f[0] = 0;
  f[1] = 0; // origin
  u[2] = toneMapping;
  u[3] = encoding;
  f[4] = eye ? 1 : 0.5; // exposure
  u[5] = eye;
  f[6] = 1.5; // cones, log10 cd/m²
  f[7] = 0.5; // rods
  f[8] = 0.25; // compensation, stops
  const names = ["PBR Neutral", "AgX", "ACES"];
  return {
    label: `present (${names[toneMapping]}, ${["no encoding", "sRGB", "gamma 2.2"][encoding]}, ${eye ? "the eye" : "a camera"})`,
    route: "present",
    width: w,
    height: h,
    resources: {
      // The scene's light: a ramp over five orders of magnitude, in color.
      "0:0": halfTexture([w, h, 1], (x, y) => {
        const l = 10 ** ((x / (w - 1)) * 5 - 3);
        return [l, l * (0.5 + y / (2 * h)), l * (1 - y / (2 * h)), 1];
      }),
      "0:1": { kind: "uniform", data: params },
      // Display-referred color with coverage in alpha (a band at the bottom).
      "0:2": halfTexture([w, h, 1], (x, y) =>
        y > h - 12
          ? [0.2 * (x / w), 0.1, 0.05, 0.25 + 0.5 * (x / w)]
          : [0, 0, 0, 0],
      ),
      // The eye's adaptation grid: log2 luminance, photopic and scotopic, and a weight.
      "0:3": halfTexture([4, 4, 4], (x, y, z) => [
        x - 1.5 + z,
        y - 2 + z,
        0.5 + 0.25 * z,
        1,
      ]),
      "0:4": { kind: "sampler", filter: "linear", address: "clamp-to-edge" },
    },
    attributes: [],
    vertexCount: 3,
    instanceCount: 1,
    tolerance: { abs: 1 / 255, rel: 0 },
    expect: "match",
  };
}

/** A uniform struct from the engine's reflection (shaders/generated/sky.json), filled by field name. */
function packStruct(
  parameter: string,
  values: Record<string, number | number[]>,
  size: number,
): ArrayBuffer {
  interface Field {
    name: string;
    binding: { offset: number };
  }
  const p = (
    skyReflection as {
      parameters: {
        name: string;
        type: { elementType: { fields: Field[] } };
      }[];
    }
  ).parameters.find((x) => x.name === parameter);
  if (!p) {
    throw new Error(`no ${parameter} in sky.json`);
  }
  const buffer = new ArrayBuffer(size);
  const f = new Float32Array(buffer);
  for (const field of p.type.elementType.fields) {
    const v = values[field.name];
    if (v !== undefined) {
      f.set(typeof v === "number" ? [v] : v, field.binding.offset / 4);
    }
  }
  return buffer;
}

/** The engine's sky-view table pass: 192 × 108 texels, the sun's row and the Moon's rows (off). */
function skyViewCase(groups: number): Case {
  const norm = (v: number[]) => {
    const l = Math.hypot(...v);
    return v.map((x) => x / l);
  };
  const sky = packStruct(
    "sky",
    {
      position: [0, 0, 6360.5],
      exposure: 1e-4,
      sun: norm([0.4, 0.1, 0.3]),
      sunCos: Math.cos(0.00465),
      forward: [1, 0, 0],
      tanX: 1,
      right: [0, 1, 0],
      tanY: 0.6,
      up: [0, 0, 1],
      sunSolidAngle: 6.8e-5,
      size: [192, 108],
      steps: 30,
      bottomRadius: 6360,
      weights: Array.from(
        { length: 32 },
        (_, i) => (0.9 / (1 + (i % 4))) * (1 + (i >> 2) * 0.05),
      ),
      shape: [1, 1, 1],
    },
    368,
  );
  const atmosphere = packStruct(
    "atmosphere",
    {
      rayleighScattering: [0.0058, 0.0135, 0.0331, 0.02],
      mieScattering: [0.004, 0.004, 0.004, 0.004],
      mieExtinction: [0.0044, 0.0044, 0.0044, 0.0044],
      ozoneAbsorption: [0.00065, 0.00188, 0.000085, 0.001],
      solarIrradiance: [1.5, 1.8, 1.9, 1.7],
      bottomRadius: 6360,
      topRadius: 6460,
      rayleighScaleHeight: 8,
      mieScaleHeight: 1.2,
      miePhaseG: 0.8,
      groundAlbedo: 0.3,
    },
    112,
  );
  return {
    label: `sky-view table (${groups === 1 ? "group 0" : "group 1, the second instance"})`,
    route: "skyView",
    width: 192,
    height: 112,
    resources: {
      "0:0": { kind: "uniform", data: atmosphere },
      "2:0": { kind: "uniform", data: sky },
      // Smooth stand-ins for the transmittance and multiple-scattering tables.
      "1:1": halfTexture([256, 64, 1], (x, y) => {
        const t = Math.exp(-(1 - x / 255) * 2 - (y / 63) * 0.5);
        return [t, t ** 1.2, t ** 1.5, t ** 1.1];
      }),
      "1:2": { kind: "sampler", filter: "linear", address: "clamp-to-edge" },
      "1:3": halfTexture([32, 32, 1], (x, y) => [
        0.01 * (x / 31),
        0.02 * (y / 31),
        0.015,
        0.005,
      ]),
    },
    attributes: [],
    vertexCount: 3,
    instanceCount: groups,
    tolerance: { abs: 0, rel: 1e-4 },
    expect: "match",
  };
}

function probeCase(
  route: string,
  expect: Case["expect"],
  uniform: number[],
  uniformKind: "f32" | "i32" = "f32",
): Case {
  // 256 bytes, past any block here: a GLSL block that reads more than WGSL
  // declares (matCx2's std140 columns) still draws, so the values show it.
  const data = new ArrayBuffer(256);
  (uniformKind === "f32" ? new Float32Array(data) : new Int32Array(data)).set(
    uniform,
  );
  return {
    label: `probe: ${route}`,
    route,
    width: 64,
    height: 64,
    resources: { "0:0": { kind: "uniform", data } },
    attributes: [],
    vertexCount: 3,
    instanceCount: 1,
    tolerance: { abs: 1e-6, rel: 0 },
    expect,
  };
}

function cases(): Case[] {
  return [
    surfaceCase(),
    presentCase(1, 1, 1),
    presentCase(0, 2, 0),
    presentCase(2, 0, 0),
    skyViewCase(1),
    skyViewCase(2),
    // mix() over integer vectors: GLSL ES 3.00 has no such overload.
    probeCase(
      "selectInt",
      "no-compile",
      [10, 20, 30, 40, 200, 210, 220, 230],
      "i32",
    ),
    probeCase("invariant", "match", []),
    // mat3x2 columns (1, 2), (3, 4), (5, 6) as WGSL lays them (8 bytes
    // apart), then `after` = (7, 8, 9, 10). std140 reads columns 16 apart.
    probeCase("matCx2", "mismatch", [1, 2, 3, 4, 5, 6, 0, 0, 7, 8, 9, 10]),
  ];
}

// --- drawing on WebGPU ------------------------------------------------------------------

const keyOf = (b: Binding) => `${b.group}:${b.binding}`;

/** The resources an entry point binds, from naga's reflection (the same globals the WGSL uses). */
function usedBindings(route: RouteManifest): Binding[] {
  const seen = new Map<string, Binding>();
  for (const e of route.entries) {
    const v = e.clipControl;
    for (const u of v.uniforms ?? []) {
      seen.set(keyOf(u.global), u.global);
    }
    for (const t of v.textures ?? []) {
      seen.set(keyOf(t.texture), t.texture);
      if (t.sampler) {
        seen.set(keyOf(t.sampler), t.sampler);
      }
    }
  }
  return [...seen.values()];
}

const VERTEX_FORMAT: Record<Attribute["format"], { size: number }> = {
  float32x2: { size: 8 },
  float32x3: { size: 12 },
  uint32: { size: 4 },
};

function gpuTexture(
  device: GPUDevice,
  r: Extract<Resource, { kind: "texture" }>,
): GPUTexture {
  const [w, h, d] = r.size;
  const texture = device.createTexture({
    size: [w, h, d],
    dimension: r.dim,
    format: r.format,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const bytesPerTexel =
    r.format === "rgba32uint" ? 16 : r.format === "rgba16float" ? 8 : 4;
  device.queue.writeTexture(
    { texture },
    r.data as Uint8Array<ArrayBuffer>,
    { bytesPerRow: w * bytesPerTexel, rowsPerImage: h },
    [w, h, d],
  );
  return texture;
}

const lostFirst = new WeakMap<GPUDevice, Promise<never>>();

/**
 * Races a WebGPU await against the device's loss, so a lost device throws with
 * its reason instead of leaving the run waiting.
 */
function alive<T>(device: GPUDevice, work: Promise<T>): Promise<T> {
  let lost = lostFirst.get(device);
  if (!lost) {
    lost = device.lost.then((info) => {
      throw new Error(`WebGPU device lost (${info.reason}): ${info.message}`);
    });
    // Destroying the device at the end of the run settles this; it is not
    // an unhandled rejection.
    lost.catch(() => undefined);
    lostFirst.set(device, lost);
  }
  return Promise.race([work, lost]);
}

async function drawWebGpu(
  device: GPUDevice,
  c: Case,
  tag = "",
): Promise<Float32Array> {
  const route = routeOf(c.route);
  const vertex = route.entries.find((e) => e.stage === "vertex")!;
  const fragment = route.entries.find((e) => e.stage === "fragment")!;
  const module = (e: EntryManifest) =>
    device.createShaderModule({ code: file(e.wgsl) + tag });
  device.pushErrorScope("validation");
  const pipeline = await alive(
    device,
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: {
        module: module(vertex),
        entryPoint: vertex.entry,
        buffers: c.attributes.map((a) => ({
          arrayStride: VERTEX_FORMAT[a.format].size,
          attributes: [
            { shaderLocation: a.location, offset: 0, format: a.format },
          ],
        })),
      },
      fragment: {
        module: module(fragment),
        entryPoint: fragment.entry,
        targets: [{ format: "rgba32float" }],
      },
      primitive: {
        topology: "triangle-list",
        cullMode: "none",
        frontFace: "ccw",
      },
    }),
  );
  const groups = new Map<number, GPUBindGroupEntry[]>();
  for (const b of usedBindings(route)) {
    const r = c.resources[keyOf(b)];
    if (!r) {
      throw new Error(`${c.label}: no resource for ${b.name} (${keyOf(b)})`);
    }
    let resource: GPUBindingResource;
    if (r.kind === "uniform") {
      const buffer = device.createBuffer({
        size: r.data.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(buffer, 0, r.data);
      resource = { buffer };
    } else if (r.kind === "texture") {
      resource = gpuTexture(device, r).createView();
    } else {
      resource = device.createSampler({
        magFilter: r.filter,
        minFilter: r.filter,
        addressModeU: r.address,
        addressModeV: r.address,
        addressModeW: r.address,
      });
    }
    const list = groups.get(b.group) ?? [];
    list.push({ binding: b.binding, resource });
    groups.set(b.group, list);
  }
  const target = device.createTexture({
    size: [c.width, c.height],
    format: "rgba32float",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: target.createView(),
        loadOp: "clear",
        storeOp: "store",
        clearValue: [0, 0, 0, 0],
      },
    ],
  });
  pass.setPipeline(pipeline);
  for (const [group, entries] of groups) {
    pass.setBindGroup(
      group,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(group),
        entries,
      }),
    );
  }
  c.attributes.forEach((a, slot) => {
    const buffer = device.createBuffer({
      size: a.data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(buffer, 0, a.data as Float32Array<ArrayBuffer>);
    pass.setVertexBuffer(slot, buffer);
  });
  pass.draw(c.vertexCount, c.instanceCount);
  pass.end();
  const bytesPerRow = Math.ceil((c.width * 16) / 256) * 256;
  const read = device.createBuffer({
    size: bytesPerRow * c.height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  encoder.copyTextureToBuffer(
    { texture: target },
    { buffer: read, bytesPerRow },
    [c.width, c.height],
  );
  device.queue.submit([encoder.finish()]);
  const error = await alive(device, device.popErrorScope());
  if (error) {
    throw new Error(`${c.label} on WebGPU: ${error.message}`);
  }
  await alive(device, read.mapAsync(GPUMapMode.READ));
  const rows = new Float32Array(read.getMappedRange());
  const out = new Float32Array(c.width * c.height * 4);
  for (let y = 0; y < c.height; y++) {
    out.set(
      rows.subarray((y * bytesPerRow) / 4, (y * bytesPerRow) / 4 + c.width * 4),
      y * c.width * 4,
    );
  }
  read.unmap();
  return out;
}

// --- drawing on WebGL 2 ------------------------------------------------------------------

interface Gl {
  gl: WebGL2RenderingContext;
  clipControl: {
    clipControlEXT(origin: number, depth: number): void;
    LOWER_LEFT_EXT: number;
    UPPER_LEFT_EXT: number;
    NEGATIVE_ONE_TO_ONE_EXT: number;
    ZERO_TO_ONE_EXT: number;
  } | null;
}

function compileProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): { program: WebGLProgram | null; log: string[] } {
  const log: string[] = [];
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      log.push(
        `${type === gl.VERTEX_SHADER ? "vertex" : "fragment"}: ${gl.getShaderInfoLog(s) ?? "(no log)"}`.trim(),
      );
    }
    return s;
  };
  const program = gl.createProgram()!;
  const vs = shader(gl.VERTEX_SHADER, vertex);
  const fs = shader(gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  const linked = gl.getProgramParameter(program, gl.LINK_STATUS) as boolean;
  if (!linked) {
    log.push(`link: ${gl.getProgramInfoLog(program) ?? "(no log)"}`.trim());
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!linked) {
    gl.deleteProgram(program);
  }
  return { program: linked ? program : null, log };
}

/** Internal format, format and type per texture format. */
const GL_TEXTURE: Record<
  Extract<Resource, { kind: "texture" }>["format"],
  (gl: WebGL2RenderingContext) => [number, number, number]
> = {
  rgba16float: (gl) => [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
  rgba8unorm: (gl) => [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  rgba32uint: (gl) => [gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT],
};

function drawWebGl(
  { gl, clipControl }: Gl,
  c: Case,
  variant: VariantName,
  frontFace: "ccw" | "cw",
): { pixels: Float32Array | null; log: string[] } {
  const route = routeOf(c.route);
  const vertex = route.entries.find((e) => e.stage === "vertex")!;
  const fragment = route.entries.find((e) => e.stage === "fragment")!;
  const vf = vertex[variant].file;
  const ff = fragment[variant].file;
  if (!vf || !ff) {
    return {
      pixels: null,
      log: [vertex[variant].error ?? fragment[variant].error ?? "no GLSL"],
    };
  }
  const { program, log } = compileProgram(gl, file(vf), file(ff));
  if (!program) {
    return { pixels: null, log };
  }
  // Every GL error, with the step it followed (a stale one from an earlier
  // case is drained first and named as such).
  const check = (step: string) => {
    for (let e = gl.getError(); e !== gl.NO_ERROR; e = gl.getError()) {
      log.push(`${step}: GL error 0x${e.toString(16)}`);
    }
  };
  check("before this case");
  gl.useProgram(program);
  const cleanup: (() => void)[] = [() => gl.deleteProgram(program)];
  let unit = 0;
  try {
    // Uniform blocks, by naga's block names. Binding points are given out in
    // order, one per WGSL (group, binding): WebGL 2 guarantees only 24
    // (MAX_UNIFORM_BUFFER_BINDINGS), so (group, binding) can't name them
    // directly (the sky's group 2 would be past it).
    const points = new Map<string, number>();
    const point = (b: Binding) => {
      const key = keyOf(b);
      if (!points.has(key)) {
        points.set(key, points.size);
      }
      return points.get(key)!;
    };
    const buffers = new Map<string, WebGLBuffer>();
    for (const e of [vertex, fragment]) {
      const v = e[variant];
      for (const u of v.uniforms ?? []) {
        const r = c.resources[keyOf(u.global)];
        if (r?.kind !== "uniform") {
          throw new Error(`${c.label}: no uniform for ${u.global.name}`);
        }
        const index = gl.getUniformBlockIndex(program, u.glsl);
        if (index === gl.INVALID_INDEX) {
          log.push(`no uniform block ${u.glsl}`);
          continue;
        }
        gl.uniformBlockBinding(program, index, point(u.global));
        let buffer = buffers.get(keyOf(u.global));
        if (!buffer) {
          buffer = gl.createBuffer()!;
          gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
          gl.bufferData(gl.UNIFORM_BUFFER, r.data, gl.STATIC_DRAW);
          buffers.set(keyOf(u.global), buffer);
          const b = buffer;
          cleanup.push(() => gl.deleteBuffer(b));
        }
        gl.bindBufferBase(gl.UNIFORM_BUFFER, point(u.global), buffer);
      }
      // Combined samplers: one texture unit each, the WGSL sampler's state as a sampler object.
      for (const t of v.textures ?? []) {
        const r = c.resources[keyOf(t.texture)];
        if (r?.kind !== "texture") {
          throw new Error(`${c.label}: no texture for ${t.texture.name}`);
        }
        const target = r.dim === "3d" ? gl.TEXTURE_3D : gl.TEXTURE_2D;
        const texture = gl.createTexture()!;
        cleanup.push(() => gl.deleteTexture(texture));
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(target, texture);
        const [internal, format, type] = GL_TEXTURE[r.format](gl);
        const [w, h, d] = r.size;
        if (r.dim === "3d") {
          gl.texImage3D(target, 0, internal, w, h, d, 0, format, type, r.data);
        } else {
          gl.texImage2D(target, 0, internal, w, h, 0, format, type, r.data);
        }
        gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        let sampler: WebGLSampler | null = null;
        if (t.sampler) {
          const s = c.resources[keyOf(t.sampler)];
          if (s?.kind !== "sampler") {
            throw new Error(`${c.label}: no sampler for ${t.sampler.name}`);
          }
          sampler = gl.createSampler()!;
          const filter = s.filter === "linear" ? gl.LINEAR : gl.NEAREST;
          const wrap = s.address === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
          gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, filter);
          gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, filter);
          for (const p of [
            gl.TEXTURE_WRAP_S,
            gl.TEXTURE_WRAP_T,
            gl.TEXTURE_WRAP_R,
          ]) {
            gl.samplerParameteri(sampler, p, wrap);
          }
          const sm = sampler;
          cleanup.push(() => gl.deleteSampler(sm));
        }
        gl.bindSampler(unit, sampler);
        gl.uniform1i(gl.getUniformLocation(program, t.glsl), unit);
        unit++;
      }
    }
    const maxPoints = gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS) as number;
    if (points.size > maxPoints) {
      throw new Error(
        `${c.label}: ${points.size} uniform buffer points, past MAX_UNIFORM_BUFFER_BINDINGS (${maxPoints})`,
      );
    }
    check("uniform blocks and textures");
    // Vertex attributes at naga's `layout(location = n)`, the WGSL's own.
    const vao = gl.createVertexArray()!;
    cleanup.push(() => gl.deleteVertexArray(vao));
    gl.bindVertexArray(vao);
    for (const a of c.attributes) {
      const buffer = gl.createBuffer()!;
      cleanup.push(() => gl.deleteBuffer(buffer));
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, a.data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(a.location);
      if (a.format === "uint32") {
        gl.vertexAttribIPointer(a.location, 1, gl.UNSIGNED_INT, 0, 0);
      } else {
        gl.vertexAttribPointer(
          a.location,
          a.format === "float32x3" ? 3 : 2,
          gl.FLOAT,
          false,
          0,
          0,
        );
      }
    }
    const target = gl.createTexture()!;
    cleanup.push(() => gl.deleteTexture(target));
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, c.width, c.height);
    const fb = gl.createFramebuffer()!;
    cleanup.push(() => gl.deleteFramebuffer(fb));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      target,
      0,
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("the RGBA32F target is incomplete");
    }
    if (clipControl) {
      if (variant === "clipControl") {
        clipControl.clipControlEXT(
          clipControl.UPPER_LEFT_EXT,
          clipControl.ZERO_TO_ONE_EXT,
        );
      } else {
        clipControl.clipControlEXT(
          clipControl.LOWER_LEFT_EXT,
          clipControl.NEGATIVE_ONE_TO_ONE_EXT,
        );
      }
    }
    gl.frontFace(frontFace === "ccw" ? gl.CCW : gl.CW);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.viewport(0, 0, c.width, c.height);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    check("attributes, target and state");
    gl.drawArraysInstanced(gl.TRIANGLES, 0, c.vertexCount, c.instanceCount);
    check("draw");
    if (gl.isContextLost()) {
      throw new Error(`${c.label}: the WebGL 2 context was lost in the draw`);
    }
    const pixels = new Float32Array(c.width * c.height * 4);
    gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.FLOAT, pixels);
    check("read");
    return { pixels, log };
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    for (let i = 0; i <= unit; i++) {
      gl.bindSampler(i, null);
    }
    for (const f of cleanup) {
      f();
    }
  }
}

// --- comparing -----------------------------------------------------------------------

interface Difference {
  maxAbs: number;
  maxRel: number;
  /** Values outside the tolerance, of all compared. */
  over: number;
  compared: number;
  /** The first value outside it: pixel, channel, both values. */
  first: {
    x: number;
    y: number;
    channel: number;
    webgpu: number;
    webgl2: number;
  } | null;
}

function compare(a: Float32Array, b: Float32Array, c: Case): Difference {
  let maxAbs = 0;
  let maxRel = 0;
  let over = 0;
  let first: Difference["first"] = null;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    const d = Math.abs(x - y);
    const rel = d / Math.max(Math.abs(x), 1e-30);
    const bad =
      Number.isNaN(d) ||
      (d > c.tolerance.abs && (c.tolerance.rel === 0 || rel > c.tolerance.rel));
    if (!Number.isNaN(d)) {
      maxAbs = Math.max(maxAbs, d);
      if (d > 0) {
        maxRel = Math.max(maxRel, rel);
      }
    }
    if (bad) {
      over++;
      if (!first) {
        const p = i >> 2;
        first = {
          x: p % c.width,
          y: Math.floor(p / c.width),
          channel: i & 3,
          webgpu: x,
          webgl2: y,
        };
      }
    }
  }
  return { maxAbs, maxRel, over, compared: a.length, first };
}

// --- the run ---------------------------------------------------------------------------

export interface ParityRow {
  case: string;
  route: string;
  expect: Case["expect"];
  variant: VariantName;
  frontFace: "ccw" | "cw";
  /** What happened: matched, differed, did not compile, refused by naga at build time, or skipped. */
  outcome: "match" | "differs" | "no-compile" | "refused" | "skipped";
  /** Whether the outcome is what the case expects. */
  asExpected: boolean;
  difference: Difference | null;
  log: string[];
}

export interface CostRow {
  route: string;
  repetitions: number;
  /** WebGL 2: compile and link one program, ms: the first and the median. */
  webgl2: { firstMs: number; medianMs: number };
  /** WebGPU: two shader modules and a render pipeline (async), ms. */
  webgpu: { firstMs: number; medianMs: number };
}

const REPETITIONS = 15;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

let root: HTMLElement | null = null;
const TEMPLATE = `
<h1>Shader route: Slang → WGSL → naga → GLSL ES 3.00</h1>
<p>CS-32: the engine's WebGL 2 entry points, translated at build time by a pinned native naga (30.0.2),
drawn on WebGL 2 beside the same WGSL on WebGPU with the same inputs, into RGBA32F targets, then compared.</p>
<p class="status">Not run.</p>
<table class="rows"></table>
<pre class="costs"></pre>`;

async function runShaderRoute(): Promise<unknown> {
  const status = root?.querySelector<HTMLElement>(".status");
  const say = (text: string) => {
    if (status) {
      status.textContent = text;
    }
  };
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) {
    throw new Error("no WebGPU adapter");
  }
  const device = await adapter.requestDevice();
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false });
  try {
    if (!gl) {
      throw new Error("no WebGL 2 context");
    }
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("no EXT_color_buffer_float");
    }
    const clipControl = gl.getExtension(
      "EXT_clip_control",
    ) as Gl["clipControl"];
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const glInfo = {
      renderer: debug
        ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER),
      clipControl: Boolean(clipControl),
    };
    const rows: ParityRow[] = [];
    const selfCheck: { case: string; maxAbs: number }[] = [];
    for (const c of cases()) {
      say(`drawing ${c.label}`);
      const route = routeOf(c.route);
      const refused = route.entries.find((e) => e.clipControl.error);
      let reference: Float32Array | null = null;
      if (!refused) {
        reference = await drawWebGpu(device, c);
        // WebGPU against itself, as the plan asks before any threshold is used.
        const again = await drawWebGpu(device, c);
        selfCheck.push({
          case: c.label,
          maxAbs: compare(reference, again, c).maxAbs,
        });
      }
      for (const variant of ["clipControl", "adjusted"] as const) {
        for (const frontFace of c.facing
          ? (["ccw", "cw"] as const)
          : (["ccw"] as const)) {
          const base = {
            case: c.label,
            route: c.route,
            expect: c.expect,
            variant,
            frontFace,
          };
          if (refused) {
            rows.push({
              ...base,
              outcome: "refused",
              asExpected: false,
              difference: null,
              log: [refused.clipControl.error!],
            });
            continue;
          }
          if (variant === "clipControl" && !clipControl) {
            rows.push({
              ...base,
              outcome: "skipped",
              asExpected: false,
              difference: null,
              log: ["no EXT_clip_control"],
            });
            continue;
          }
          const { pixels, log } = drawWebGl(
            { gl, clipControl },
            c,
            variant,
            frontFace,
          );
          if (!pixels) {
            rows.push({
              ...base,
              outcome: "no-compile",
              asExpected: c.expect === "no-compile",
              difference: null,
              log,
            });
            continue;
          }
          const difference = compare(reference!, pixels, c);
          const outcome = difference.over === 0 ? "match" : "differs";
          // A shader that reads its facing matches WebGPU's counterclockwise
          // front faces with CCW under clip control (upper left), and with CW
          // under naga's Y flip; the other setting is drawn to show it differs.
          const wrongFace =
            c.facing === true &&
            frontFace !== (variant === "clipControl" ? "ccw" : "cw");
          rows.push({
            ...base,
            outcome,
            asExpected: wrongFace
              ? outcome === "differs"
              : (outcome === "match") === (c.expect === "match") &&
                !log.some((line) => line.includes("GL error")),
            difference,
            log,
          });
        }
      }
    }

    // Costs: compile and link per program, against a WebGPU pipeline, with unique sources.
    const costs: CostRow[] = [];
    // A comment after the first line, new on every call, so no program or
    // pipeline cache keyed on the source text answers.
    let tag = 0;
    const unique = (source: string) => {
      tag++;
      return source.replace("\n", `\n// rep ${tag}\n`);
    };
    for (const name of ["surface", "present", "skyView"]) {
      say(`timing ${name}`);
      const route = routeOf(name);
      const v = route.entries.find((e) => e.stage === "vertex")!;
      const f = route.entries.find((e) => e.stage === "fragment")!;
      const vs = file(v.clipControl.file!);
      const fs = file(f.clipControl.file!);
      const webgl2: number[] = [];
      const webgpu: number[] = [];
      const c = cases().find((x) => x.route === name)!;
      for (let i = 0; i < REPETITIONS; i++) {
        const t0 = performance.now();
        const { program } = compileProgram(gl, unique(vs), unique(fs));
        webgl2.push(performance.now() - t0);
        gl.deleteProgram(program);
        if (gl.isContextLost()) {
          throw new Error(`${name}: the WebGL 2 context was lost while timing`);
        }
        const t1 = performance.now();
        await alive(
          device,
          device.createRenderPipelineAsync({
            layout: "auto",
            vertex: {
              module: device.createShaderModule({ code: unique(file(v.wgsl)) }),
              entryPoint: v.entry,
              buffers: c.attributes.map((a) => ({
                arrayStride: VERTEX_FORMAT[a.format].size,
                attributes: [
                  { shaderLocation: a.location, offset: 0, format: a.format },
                ],
              })),
            },
            fragment: {
              module: device.createShaderModule({ code: unique(file(f.wgsl)) }),
              entryPoint: f.entry,
              targets: [{ format: "rgba32float" }],
            },
          }),
        );
        webgpu.push(performance.now() - t1);
      }
      costs.push({
        route: name,
        repetitions: REPETITIONS,
        webgl2: { firstMs: webgl2[0]!, medianMs: median(webgl2) },
        webgpu: { firstMs: webgpu[0]!, medianMs: median(webgpu) },
      });
    }

    const table = root?.querySelector("table.rows");
    if (table) {
      table.replaceChildren();
      const line = (cells: string[], tag: "th" | "td") => {
        const tr = document.createElement("tr");
        for (const text of cells) {
          const cell = document.createElement(tag);
          cell.textContent = text;
          tr.append(cell);
        }
        table.append(tr);
      };
      line(
        [
          "case",
          "GLSL",
          "front face",
          "outcome",
          "as expected",
          "largest difference",
        ],
        "th",
      );
      for (const r of rows) {
        line(
          [
            r.case,
            r.variant,
            r.frontFace,
            r.outcome,
            r.asExpected ? "yes" : "no",
            r.difference
              ? `${r.difference.maxAbs.toPrecision(3)} (${r.difference.over} of ${r.difference.compared} over)`
              : (r.log[0]?.slice(0, 120) ?? ""),
          ],
          "td",
        );
      }
    }
    const pre = root?.querySelector(".costs");
    if (pre) {
      pre.textContent = costs
        .map(
          (c) =>
            `${c.route}: WebGL 2 compile and link ${c.webgl2.medianMs.toFixed(2)} ms median (first ${c.webgl2.firstMs.toFixed(2)}); WebGPU pipeline ${c.webgpu.medianMs.toFixed(2)} ms median (first ${c.webgpu.firstMs.toFixed(2)})`,
        )
        .join("\n");
    }
    const unexpected = rows.filter(
      (r) =>
        !r.asExpected && r.outcome !== "refused" && r.outcome !== "skipped",
    );
    say(`${rows.length} rows; ${unexpected.length} not as expected`);
    return {
      webgl2: glInfo,
      settings: {
        repetitions: REPETITIONS,
        targets: "rgba32float",
        naga: "30.0.2",
      },
      selfCheck,
      rows,
      costs,
      unexpected: unexpected.length,
    };
  } finally {
    device.destroy();
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

export const harness: Harness = {
  mount(element) {
    root = element;
    root.innerHTML = TEMPLATE;
    return { run: runShaderRoute };
  },
};
