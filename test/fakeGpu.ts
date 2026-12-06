/**
 * A WebGPU stand-in for Node: every object is a proxy that accepts any
 * call, so engine setup runs end to end and its layouts can be recorded
 * (test/limits.test.ts). Nothing is drawn or validated by it.
 */

const ASYNC = new Set([
  "createComputePipelineAsync",
  "createRenderPipelineAsync",
  "mapAsync",
  "onSubmittedWorkDone",
  "popErrorScope",
  "getCompilationInfo",
]);

function fake(
  label: string,
  overrides: Record<PropertyKey, unknown> = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stand-in for any WebGPU object
): any {
  const target = function () {} as unknown as Record<PropertyKey, unknown>;
  return new Proxy(target, {
    get(_t, key) {
      if (key in overrides) {
        return overrides[key];
      }
      if (key === "then") {
        return undefined;
      }
      if (key === Symbol.toPrimitive) {
        return () => 0;
      }
      if (key === "label") {
        return label;
      }
      if (typeof key === "string" && ASYNC.has(key)) {
        return () =>
          Promise.resolve(
            key === "getCompilationInfo"
              ? { messages: [] }
              : fake(`${label}.${key}`),
          );
      }
      if (key === "getMappedRange") {
        return (_offset = 0, size = 1 << 20) => new ArrayBuffer(size);
      }
      return fake(`${label}.${String(key)}`);
    },
    set(_t, key, value) {
      overrides[key] = value;
      return true;
    },
    apply() {
      return fake(`${label}()`);
    },
    construct() {
      return fake(`new ${label}`);
    },
  });
}

/** What a fake texture was created with, for checking copies. */
interface FakeTexture {
  width: number;
  height: number;
  depthOrArrayLayers: number;
  format: GPUTextureFormat;
  mipLevelCount: number;
  usage: number;
}
const fakeTextures = new WeakMap<object, FakeTexture>();

/** Usage bits as WebGPU defines them (the globals may not be installed). */
const COPY_SRC = 0x1;
const COPY_DST = 0x2;

/**
 * Checks a `copyTextureToTexture` as WebGPU validation would, for textures
 * the fake device made (others pass): each side's mip level exists, the
 * copy's box (origin and size, layers included) lies within that mip, the
 * formats match, the source has COPY_SRC and the destination COPY_DST, and
 * the two are different textures. Throws on the first failure.
 */
export function checkTextureCopy(
  source: GPUTexelCopyTextureInfo,
  destination: GPUTexelCopyTextureInfo,
  size: GPUExtent3D,
): void {
  const src = fakeTextures.get(source.texture);
  const dst = fakeTextures.get(destination.texture);
  if (!src || !dst) {
    return;
  }
  const [w, h, d] = Array.isArray(size)
    ? [size[0] ?? 1, size[1] ?? 1, size[2] ?? 1]
    : [
        (size as GPUExtent3DDict).width,
        (size as GPUExtent3DDict).height ?? 1,
        (size as GPUExtent3DDict).depthOrArrayLayers ?? 1,
      ];
  const fail = (why: string) => {
    throw new Error(`copyTextureToTexture: ${why}`);
  };
  if (source.texture === destination.texture) {
    fail("source and destination are the same texture");
  }
  if (src.format !== dst.format) {
    fail(`formats differ (${src.format}, ${dst.format})`);
  }
  if (!(src.usage & COPY_SRC)) {
    fail("the source lacks COPY_SRC");
  }
  if (!(dst.usage & COPY_DST)) {
    fail("the destination lacks COPY_DST");
  }
  for (const [name, side, t] of [
    ["source", source, src],
    ["destination", destination, dst],
  ] as const) {
    const mip = side.mipLevel ?? 0;
    if (mip >= t.mipLevelCount) {
      fail(`${name} mip ${mip} of ${t.mipLevelCount}`);
    }
    const o = side.origin;
    const [x, y, z] = Array.isArray(o)
      ? [o[0] ?? 0, o[1] ?? 0, o[2] ?? 0]
      : [
          (o as GPUOrigin3DDict | undefined)?.x ?? 0,
          (o as GPUOrigin3DDict | undefined)?.y ?? 0,
          (o as GPUOrigin3DDict | undefined)?.z ?? 0,
        ];
    const mw = Math.max(1, t.width >> mip);
    const mh = Math.max(1, t.height >> mip);
    if (x + w > mw || y + h > mh) {
      fail(`${name} box ${x + w}x${y + h} past mip ${mip}'s ${mw}x${mh}`);
    }
    if (z + d > t.depthOrArrayLayers) {
      fail(`${name} layers ${z} to ${z + d} past ${t.depthOrArrayLayers}`);
    }
  }
}

/** A synthetic device: what its adapter offers and says of itself. */
export interface Persona {
  /** Features the adapter offers (a device gets those that are requested). */
  features: readonly string[];
  limits: Record<string, number>;
  info: {
    vendor: string;
    architecture: string;
    isFallbackAdapter: boolean;
  };
  canvasFormat: GPUTextureFormat;
}

const ALL_FEATURES = [
  "core-features-and-limits",
  "indirect-first-instance",
  "timestamp-query",
  "texture-compression-bc",
  "texture-compression-etc2",
  "texture-compression-astc",
  "shader-f16",
  "float32-filterable",
  "float32-blendable",
  "subgroups",
  "clip-distances",
  "dual-source-blending",
];

/** The spec's default limits: the smallest device there is. */
const SPEC_LIMITS: Record<string, number> = {
  maxTextureDimension2D: 8192,
  maxTextureArrayLayers: 256,
  maxBindGroups: 4,
  maxStorageBuffersPerShaderStage: 8,
  maxStorageBufferBindingSize: 128 * 2 ** 20,
  maxUniformBufferBindingSize: 64 * 2 ** 10,
  maxBufferSize: 256 * 2 ** 20,
};

const without = (...names: string[]) =>
  ALL_FEATURES.filter((f) => !names.includes(f));

/** Named synthetic devices (docs/superpowers/plans/2026-11-13-engine-profiles.md, section 4). */
export const personas = {
  "m2-chrome": {
    features: without(
      "texture-compression-bc",
      "clip-distances",
      "dual-source-blending",
    ),
    limits: {
      ...SPEC_LIMITS,
      maxTextureDimension2D: 16384,
      maxTextureArrayLayers: 2048,
      maxStorageBufferBindingSize: 2 ** 31 - 1,
      maxBufferSize: 2 ** 32,
    },
    info: {
      vendor: "apple",
      architecture: "metal-3",
      isFallbackAdapter: false,
    },
    canvasFormat: "bgra8unorm",
  },
  "intel-uhd-4k": {
    features: without("texture-compression-astc", "texture-compression-etc2"),
    limits: {
      ...SPEC_LIMITS,
      maxTextureDimension2D: 16384,
      maxTextureArrayLayers: 2048,
      maxStorageBufferBindingSize: 2 ** 30,
      maxBufferSize: 2 ** 31,
    },
    info: {
      vendor: "intel",
      architecture: "gen-12lp",
      isFallbackAdapter: false,
    },
    canvasFormat: "bgra8unorm",
  },
  swiftshader: {
    features: without("timestamp-query", "subgroups", "shader-f16"),
    limits: { ...SPEC_LIMITS, maxStorageBufferBindingSize: 2 ** 30 },
    info: {
      vendor: "google",
      architecture: "swiftshader",
      isFallbackAdapter: true,
    },
    canvasFormat: "rgba8unorm",
  },
  "minimum-limits": {
    features: ALL_FEATURES,
    limits: SPEC_LIMITS,
    info: { vendor: "fake", architecture: "fake", isFallbackAdapter: false },
    canvasFormat: "bgra8unorm",
  },
  "no-optional-features": {
    features: [],
    limits: { ...SPEC_LIMITS, maxTextureDimension2D: 16384 },
    info: { vendor: "fake", architecture: "fake", isFallbackAdapter: false },
    canvasFormat: "bgra8unorm",
  },
  "no-float32-blendable": {
    features: without("float32-blendable"),
    limits: { ...SPEC_LIMITS, maxTextureDimension2D: 16384 },
    info: { vendor: "fake", architecture: "fake", isFallbackAdapter: false },
    canvasFormat: "bgra8unorm",
  },
} satisfies Record<string, Persona>;

export type PersonaName = keyof typeof personas;

/** A device with `limits` (any limit not given is large). */
export function fakeDevice(
  limits: Record<string, number>,
  features: Iterable<string> = [],
): GPUDevice {
  const all = new Proxy(limits, {
    get: (t, key: string) => t[key] ?? 2 ** 30,
  });
  const device: Record<PropertyKey, unknown> = {
    limits: all,
    features: new Set<string>(features),
    lost: new Promise(() => {}),
    addEventListener: () => {},
    pushErrorScope: () => {},
    popErrorScope: () => Promise.resolve(null),
    destroy: () => {},
  };
  // Buffers report the size they were created with (tables read it).
  device.createBuffer = (d: GPUBufferDescriptor) =>
    fake(`buffer ${d.label ?? ""}`, {
      size: d.size,
      usage: d.usage,
      destroy: () => {},
      getMappedRange: (_o = 0, size = d.size) => new ArrayBuffer(size),
    });
  device.createTexture = (d: GPUTextureDescriptor) => {
    const size = d.size as number[] | GPUExtent3DDict;
    const [width, height, depth] = Array.isArray(size)
      ? [size[0] ?? 1, size[1] ?? 1, size[2] ?? 1]
      : [
          (size as GPUExtent3DDict).width,
          (size as GPUExtent3DDict).height ?? 1,
          (size as GPUExtent3DDict).depthOrArrayLayers ?? 1,
        ];
    const described: FakeTexture = {
      width,
      height,
      depthOrArrayLayers: depth,
      format: d.format,
      mipLevelCount: d.mipLevelCount ?? 1,
      usage: d.usage,
    };
    const texture = fake(`texture ${d.label ?? ""}`, {
      ...described,
      destroy: () => {},
    });
    fakeTextures.set(texture, described);
    return texture;
  };
  // Texture copies are checked as WebGPU would (`checkTextureCopy`).
  device.createCommandEncoder = (d?: GPUCommandEncoderDescriptor) =>
    fake(`encoder ${d?.label ?? ""}`, {
      copyTextureToTexture: checkTextureCopy,
    });
  return fake("device", device) as GPUDevice;
}

/** Installs the WebGPU globals (usage flags) Node lacks. */
export function installGpuGlobals(): void {
  const g = globalThis as Record<string, unknown>;
  g.GPUShaderStage ??= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
  g.GPUBufferUsage ??= {
    MAP_READ: 0x1,
    MAP_WRITE: 0x2,
    COPY_SRC: 0x4,
    COPY_DST: 0x8,
    INDEX: 0x10,
    VERTEX: 0x20,
    UNIFORM: 0x40,
    STORAGE: 0x80,
    INDIRECT: 0x100,
    QUERY_RESOLVE: 0x200,
  };
  g.GPUTextureUsage ??= {
    COPY_SRC: 0x1,
    COPY_DST: 0x2,
    TEXTURE_BINDING: 0x4,
    STORAGE_BINDING: 0x8,
    RENDER_ATTACHMENT: 0x10,
    TRANSIENT_ATTACHMENT: 0x20,
  };
  g.GPUMapMode ??= { READ: 0x1, WRITE: 0x2 };
  g.GPUColorWrite ??= { RED: 1, GREEN: 2, BLUE: 4, ALPHA: 8, ALL: 15 };
  // Content workers start with the engine; none run here.
  g.Worker ??= class {
    onmessage: unknown = null;
    onerror: unknown = null;
    postMessage(): void {}
    terminate(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  };
}

/**
 * `navigator.gpu` handing out `device`. With a persona, the adapter offers
 * its features, limits and info, and the device it hands out is granted the
 * offered features among `requiredFeatures` (as WebGPU does; an unoffered
 * one rejects).
 */
export function installFakeNavigator(
  device: GPUDevice | undefined,
  persona?: Persona,
): void {
  const offered = new Set(persona?.features ?? []);
  const made = device ?? fakeDevice(persona?.limits ?? {}, []);
  const adapter = {
    features: offered,
    limits: persona ? fakeDevice(persona.limits).limits : made.limits,
    info: persona?.info ?? { vendor: "fake", architecture: "fake" },
    requestDevice: (descriptor?: GPUDeviceDescriptor) => {
      const required = [...(descriptor?.requiredFeatures ?? [])] as string[];
      if (persona) {
        const missing = required.filter((f) => !offered.has(f));
        if (missing.length > 0) {
          return Promise.reject(
            new TypeError(`Unsupported features: ${missing.join(", ")}`),
          );
        }
        (made as unknown as { features: Set<string> }).features = new Set(
          required,
        );
      }
      return Promise.resolve(made);
    },
  };
  const gpu = {
    requestAdapter: () => Promise.resolve(adapter),
    getPreferredCanvasFormat: () => persona?.canvasFormat ?? "bgra8unorm",
    wgslLanguageFeatures: new Set<string>(),
  };
  Object.defineProperty(globalThis, "navigator", {
    value: { gpu, userAgent: "node", hardwareConcurrency: 4 },
    configurable: true,
  });
}

/** Stands up the persona `name` as `navigator.gpu` (Node). */
export function installPersona(name: PersonaName): Persona {
  installGpuGlobals();
  const persona: Persona = personas[name];
  installFakeNavigator(fakeDevice(persona.limits), persona);
  return persona;
}

/** An engine on the fake device (Node), for tests of CPU-side world logic. */
export async function fakeEngine(
  limits: Record<string, number> = {},
): Promise<import("../packages/core/src/scene/Engine.ts").Engine> {
  installGpuGlobals();
  installFakeNavigator(fakeDevice(limits));
  const { Engine } = await import("../packages/core/src/scene/Engine.ts");
  const engine = await Engine.create({ limits: "adapter" });
  // Every pipeline made, so a test's first frame draws whatever it adds
  // (the later round, CS-1711 and CS-1720, is test/engineCreateLater.test.ts's
  // and test/engineCreateKernels.test.ts's). The fake's workers never
  // answer, so it is started here rather than after the engine's bound.
  engine.ctx.pipelines.startLater();
  await engine.ctx.pipelines.laterSettled();
  return contentThroughLoadGltf(engine);
}

/**
 * The fake's content workers never answer, so a tileset JSON's decode
 * (`Engine.decodeTileset`, CS-1437) runs the runtime's module in this
 * process (`runtimeTilesets.ts`), and a tile's content decode
 * (`Engine.decodeContent`, a job) goes through `engine.loadGltf` instead,
 * which tests answer with decoded assets (`vi.spyOn(engine, "loadGltf")`),
 * and goes in the upload queue at once, as the job system does while no
 * loop runs. The job itself (priority, cancellation, the apply phase and a
 * running loop's wakes) is tested on a recording port in
 * test/contentJobs.test.ts, which deletes this.
 */
export function contentThroughLoadGltf<
  E extends import("../packages/core/src/scene/Engine.ts").Engine,
>(engine: E): E {
  // Tileset JSON goes through the runtime's decoder in this process
  // (CS-1437), as the workers would run it.
  engine.decodeTileset = async (json, options) => {
    const { decodeTilesetInProcess, loadRuntime } =
      await import("./runtimeTilesets.ts");
    const { readTileTable } =
      await import("../packages/core/src/streaming/tileTable.ts");
    await loadRuntime();
    options?.signal?.throwIfAborted();
    return readTileTable(decodeTilesetInProcess(json));
  };
  engine.decodeContent = (content, { signal, arrived, apply }) => {
    // The content's URL as the request path would send it, with its
    // scope's headers (still bound to its root).
    const headers = content.scope.headers as Record<string, string> | undefined;
    return import("../packages/core/src/io/requestPath.ts")
      .then(({ composeUrl }) =>
        engine.loadGltf(composeUrl(content), {
          ...(headers ? { headers } : {}),
          signal,
        }),
      )
      .then((asset) => {
        arrived();
        return apply(asset);
      });
  };
  return engine;
}

/** What `strictSubmits` reports of a fake device. */
export interface StrictSubmits {
  /** Submits refused because a command buffer reached a destroyed buffer, in order. */
  readonly rejected: string[];
  /** Whether `buffer` (one the device made after `strictSubmits`) was destroyed. */
  destroyed(buffer: object): boolean;
  /** `queue.writeBuffer` calls since `strictSubmits`. */
  readonly writes: number;
}

/**
 * WebGPU's rule that a submit fails when a command buffer uses a destroyed
 * buffer, on a fake device (opt in): buffers made from now on are marked
 * when destroyed; bind groups, bundles, passes and command buffers record
 * what they use; `queue.submit` refuses (and records) a command buffer
 * that reaches a destroyed buffer through any of them, as a validation
 * error would, and doesn't throw. The device gets one queue that keeps
 * what is set on it (the stand-in otherwise makes one per reading).
 */
export function strictSubmits(gpuDevice: GPUDevice): StrictSubmits {
  const device = gpuDevice as unknown as Record<string, unknown>;
  type Make = (...a: unknown[]) => Record<PropertyKey, unknown>;
  const createBuffer = device.createBuffer as Make;
  const destroyed = new WeakSet<object>();
  const made = new WeakSet<object>();
  const uses = new WeakMap<object, Set<object>>();
  const rejected: string[] = [];
  let writes = 0;

  device.createBuffer = (d: GPUBufferDescriptor) => {
    const buffer = createBuffer(d);
    made.add(buffer);
    buffer.destroy = () => destroyed.add(buffer);
    return buffer;
  };
  device.createBindGroup = (d: GPUBindGroupDescriptor) => {
    const group = fake(`bind group ${d.label ?? ""}`);
    const used = new Set<object>();
    for (const e of d.entries) {
      const r = e.resource as unknown as Record<string, unknown>;
      if (made.has(r)) {
        used.add(r);
      } else if (r && typeof r === "object" && made.has(r.buffer as object)) {
        used.add(r.buffer as object);
      }
    }
    uses.set(group, used);
    return group;
  };
  /** An encoder of draws and dispatches that records what it binds into `used`. */
  const recorder = (label: string, used: Set<object>, more = {}) => {
    const add = (o: unknown) => {
      if (o && typeof o === "object") {
        used.add(o);
      } else if (typeof o === "function") {
        used.add(o);
      }
    };
    return fake(label, {
      setBindGroup: (_: number, group: unknown) => add(group),
      setVertexBuffer: (_: number, buffer: unknown) => add(buffer),
      setIndexBuffer: (buffer: unknown) => add(buffer),
      drawIndirect: (buffer: unknown) => add(buffer),
      drawIndexedIndirect: (buffer: unknown) => add(buffer),
      dispatchWorkgroupsIndirect: (buffer: unknown) => add(buffer),
      executeBundles: (bundles: Iterable<unknown>) => {
        for (const b of bundles) {
          add(b);
        }
      },
      ...more,
    });
  };
  device.createRenderBundleEncoder = (d: GPURenderBundleEncoderDescriptor) => {
    const used = new Set<object>();
    return recorder(`bundle encoder ${d.label ?? ""}`, used, {
      finish: () => {
        const bundle = fake(`bundle ${d.label ?? ""}`);
        uses.set(bundle, used);
        return bundle;
      },
    });
  };
  device.createCommandEncoder = (d?: GPUCommandEncoderDescriptor) => {
    const used = new Set<object>();
    const pass = (label: string) => recorder(label, used);
    return fake(`encoder ${d?.label ?? ""}`, {
      copyTextureToTexture: checkTextureCopy,
      beginRenderPass: () => pass("render pass"),
      beginComputePass: () => pass("compute pass"),
      copyBufferToBuffer: (a: object, _: number, b: object) => {
        used.add(a);
        used.add(b);
      },
      clearBuffer: (b: object) => used.add(b),
      finish: () => {
        const commands = fake(`commands ${d?.label ?? ""}`);
        uses.set(commands, used);
        return commands;
      },
    });
  };
  /** The destroyed buffer `o` reaches through what it uses, if any. */
  const reaches = (o: object, seen: Set<object>): object | undefined => {
    if (destroyed.has(o)) {
      return o;
    }
    if (seen.has(o)) {
      return undefined;
    }
    seen.add(o);
    for (const u of uses.get(o) ?? []) {
      const found = reaches(u, seen);
      if (found) {
        return found;
      }
    }
    return undefined;
  };
  device.queue = fake("queue", {
    submit: (commands: Iterable<object>) => {
      for (const c of commands) {
        const found = reaches(c, new Set());
        if (found) {
          rejected.push(
            `a command buffer uses a destroyed buffer (${String((found as { label?: unknown }).label)})`,
          );
        }
      }
    },
    writeBuffer: () => {
      writes++;
    },
  });
  return {
    rejected,
    destroyed: (buffer) => destroyed.has(buffer),
    get writes() {
      return writes;
    },
  };
}

type Compile = (descriptor: { label?: string }) => Promise<unknown>;

/** What `heldDevice` makes: a fake device whose pipeline compiles wait to be let through. */
export interface HeldDevice {
  readonly device: GPUDevice;
  /** Every compile's label, in the order it was asked for. */
  readonly asked: string[];
  /** Each label's descriptor (the last asked for it). */
  readonly descriptors: Map<string, GPURenderPipelineDescriptor>;
  /** The labels still held. */
  held(): string[];
  /** Lets the held compiles `only` passes through go (all, without it). */
  release(only?: (label: string) => boolean): void;
  /** Lets every held compile go, and every later one through at once. */
  releaseAll(): void;
  /** Rejects the held compiles `only` passes (all, without it), as a browser does. */
  fail(only?: (label: string) => boolean): void;
  /** From now on, holds only the compiles `hold` passes; lets the rest go now and at once. */
  holdOnly(hold: (label: string) => boolean): void;
  /** The label a made pipeline was compiled with. */
  labelOf(pipeline: unknown): string | undefined;
  /** Loses the device (`device.lost` resolves). */
  lose(message?: string): void;
}

/**
 * A fake device whose pipeline compiles wait until released (test/
 * engineCreateRound.test.ts, test/engineCreateLater.test.ts). `failing`: a
 * label whose compile rejects as a browser's does; `probeRuns`: the runs
 * the sample-rate probe's readback holds (64, 8 x 8 pixels once each,
 * answers "once a pixel"; the fake's zeros "per sample").
 */
export function heldDevice(
  options: { failing?: string; probeRuns?: number } = {},
): HeldDevice {
  const device = fakeDevice(personas["m2-chrome"].limits);
  const asked: string[] = [];
  const descriptors = new Map<string, GPURenderPipelineDescriptor>();
  const labels = new WeakMap<object, string>();
  let lose: (info: GPUDeviceLostInfo) => void = () => {};
  (device as unknown as { lost: Promise<GPUDeviceLostInfo> }).lost =
    new Promise((resolve) => (lose = resolve));
  if (options.probeRuns !== undefined) {
    const runs = options.probeRuns;
    const create = device.createBuffer.bind(device);
    device.createBuffer = (d) => {
      const buffer = create(d);
      if (
        d.label === "sample-rate probe" &&
        d.usage & GPUBufferUsage.MAP_READ
      ) {
        const view = new ArrayBuffer(4);
        new Uint32Array(view)[0] = runs;
        (
          buffer as unknown as { getMappedRange: () => ArrayBuffer }
        ).getMappedRange = () => view;
      }
      return buffer;
    };
  }
  const waiting: {
    label: string;
    go: () => void;
    fail: (error: Error) => void;
  }[] = [];
  let hold: (label: string) => boolean = () => true;
  const wrap = (
    name: "createRenderPipelineAsync" | "createComputePipelineAsync",
  ) => {
    const device_ = device as unknown as Record<string, Compile>;
    const original = device_[name]!.bind(device);
    const made = (descriptor: { label?: string }) =>
      original(descriptor).then((pipeline) => {
        labels.set(pipeline as object, descriptor.label ?? "");
        return pipeline;
      });
    device_[name] = (descriptor) => {
      const label = descriptor.label ?? "";
      asked.push(label);
      descriptors.set(label, descriptor as GPURenderPipelineDescriptor);
      if (label === options.failing) {
        return Promise.reject(new Error("fake compile failure"));
      }
      if (!hold(label)) {
        return made(descriptor);
      }
      return new Promise((resolve, reject) => {
        waiting.push({
          label,
          go: () => resolve(made(descriptor)),
          fail: reject,
        });
      });
    };
  };
  wrap("createRenderPipelineAsync");
  wrap("createComputePipelineAsync");
  const release = (only?: (label: string) => boolean) => {
    for (const entry of waiting.splice(0)) {
      if (!only || only(entry.label)) {
        entry.go();
      } else {
        waiting.push(entry);
      }
    }
  };
  return {
    device,
    asked,
    descriptors,
    held: () => waiting.map((entry) => entry.label),
    release,
    releaseAll() {
      hold = () => false;
      release();
    },
    fail(only) {
      for (const entry of waiting.splice(0)) {
        if (!only || only(entry.label)) {
          entry.fail(new Error("fake compile failure"));
        } else {
          waiting.push(entry);
        }
      }
    },
    holdOnly(only) {
      hold = only;
      release((label) => !only(label));
    },
    labelOf: (pipeline) => labels.get(pipeline as object),
    lose(message = "fake loss") {
      lose({ reason: "unknown", message } as GPUDeviceLostInfo);
    },
  };
}
