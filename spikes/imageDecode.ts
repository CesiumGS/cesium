// CS-1836's Lab page (`dyno lab imageDecode`, served by
// spikes/image-decode/serve.mjs): recorded PNG, JPEG and WebP imagery,
// terrain and texture images decoded and uploaded to a WebGPU texture two
// ways, with the time of each step, the bytes the page copies, and the
// WebAssembly module's size and start. A decision tool for CS-1837 (CS-1649's
// decision 10.4): who decodes display images in decoded tiles?
//
//   platform: createImageBitmap on the image's bytes and media type, then
//     queue.copyExternalImageToTexture, as 2.0 does today.
//   wasm, wasmSimd: the spike's WebAssembly decoder (zune-jpeg, png,
//     image-webp; built without and with WebAssembly SIMD) into RGBA8 in its
//     memory, then queue.writeTexture straight from that memory.
//   platformWorker, wasmWorker: the same two decoders in a worker, as a
//     viewer's decode job runs, the result handed to the page (an ImageBitmap
//     transferred, or the pixels copied out of the module and transferred),
//     then the same upload. Their time is end to end, from the page's request
//     to the upload done.
//
// Every way runs one image at a time, in a rotating order per repetition,
// after a forced garbage collection that isn't timed. The images are in
// memory before timing starts: nothing is fetched while timed. No shader
// runs: the page only uploads textures and, in the check, reads one back.
import "../lab/harness.css";
import type { Harness } from "../lab/harness.ts";
import {
  MEDIA_TYPE,
  WasmDecoder,
  kindOf,
  type Kind,
} from "./image-decode/decoder.ts";

/** Timed repetitions after the warm-up ones: tile sets, then texture sets. */
const FULL = {
  reps: { tiles: 15, textures: 9 },
  warmup: { tiles: 3, textures: 2 },
  /** Repetitions for the module's compile, instantiation and worker start. */
  startReps: 9,
};
/** `?quick=1` (IMAGE_DECODE_QUICK=1): one repetition, a smoke run, never cited. */
const QUICK = {
  reps: { tiles: 1, textures: 1 },
  warmup: { tiles: 0, textures: 0 },
  startReps: 1,
};
let settings = FULL;

const BITMAP_OPTIONS: ImageBitmapOptions = {
  colorSpaceConversion: "none",
  premultiplyAlpha: "none",
};

const WAYS = [
  "platform",
  "wasm",
  "wasmSimd",
  "platformWorker",
  "wasmWorker",
] as const;
type Way = (typeof WAYS)[number];

const TEMPLATE = `
<h1>PNG, JPEG and WebP: the platform's decoder or a WebAssembly decoder?</h1>
<p>
  The decision (CS-1836, for CS-1837): who decodes display images in decoded tiles, each
  viewer with its platform's decoder, or cesium-runtime? Recorded imagery tiles (USGS
  orthoimagery, public domain), terrain tiles (Terrarium PNG, Terrain Tiles on AWS) and
  glTF textures (Khronos sample assets, CC0 and CC BY 4.0), with WebP made from each, are
  decoded and uploaded to a WebGPU texture by <code>createImageBitmap</code> with
  <code>copyExternalImageToTexture</code>, and by a WebAssembly decoder with
  <code>writeTexture</code>.
</p>
<div class="status">Run to measure on this machine.</div>
<h2>Same pixels both ways</h2>
<p data-id="check-note"></p>
<table data-id="check"></table>
<h2>Time per image, by step</h2>
<p data-id="ways-note"></p>
<table data-id="ways"></table>
<h2>Which is faster, by how much</h2>
<p data-id="compare-note"></p>
<table data-id="compare"></table>
<h2>The module</h2>
<p data-id="module-note"></p>
<table data-id="module"></table>`;

interface Manifest {
  sets: Record<string, string[]>;
  modules: string[];
  sources: Record<string, unknown>;
}

interface Image {
  name: string;
  bytes: Uint8Array;
  kind: Kind;
  width: number;
  height: number;
}

/** One image's run through one way. */
interface Sample {
  /** The decode: createImageBitmap's promise, or the module's call (in a worker: the worker's own time). */
  decodeMs: number;
  /** From the upload call to the queue's work done. */
  uploadMs: number;
  /** The upload call alone, on the page's thread. */
  uploadCallMs: number;
  /** From the start to the upload done. */
  totalMs: number;
  /** Bytes the page and worker write again (not transfers): see `copiedBytes`. */
  copiedBytes: number;
}

let device: GPUDevice;
let lost: string | undefined;
const textures = new Map<string, GPUTexture>();

async function gpu(): Promise<GPUDevice> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) {
    throw new Error("No WebGPU adapter.");
  }
  const d = await adapter.requestDevice();
  void d.lost.then((info) => {
    lost = info.message || info.reason;
  });
  return d;
}

function alive(): void {
  if (lost !== undefined) {
    // GPU safety: a lost device stops the run; it is never retried.
    throw new Error(`The WebGPU device was lost: ${lost}`);
  }
}

/** One texture per size, made before timing and reused. */
function texture(width: number, height: number): GPUTexture {
  const key = `${width}x${height}`;
  let t = textures.get(key);
  if (!t) {
    t = device.createTexture({
      size: [width, height],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    textures.set(key, t);
  }
  return t;
}

const blobOf = (image: Image) =>
  new Blob([image.bytes as Uint8Array<ArrayBuffer>], {
    type: MEDIA_TYPE[image.kind],
  });

/**
 * Bytes written again per image, by rule (transfers move a buffer without
 * writing it):
 *
 * - every way: the image's bytes once into its decoder (a Blob, or the
 *   module's memory), and the RGBA8 pixels once into the texture (the
 *   browser's copy for copyExternalImageToTexture or writeTexture);
 * - wasmWorker: the pixels once more, out of the module's memory for the
 *   transfer.
 */
function copiedBytes(way: Way, image: Image): number {
  const pixels = image.width * image.height * 4;
  return image.bytes.byteLength + pixels * (way === "wasmWorker" ? 2 : 1);
}

async function platform(image: Image): Promise<Sample> {
  const t0 = performance.now();
  const bitmap = await createImageBitmap(blobOf(image), BITMAP_OPTIONS);
  const t1 = performance.now();
  device.queue.copyExternalImageToTexture(
    { source: bitmap },
    { texture: texture(bitmap.width, bitmap.height) },
    [bitmap.width, bitmap.height],
  );
  const t2 = performance.now();
  await device.queue.onSubmittedWorkDone();
  const t3 = performance.now();
  bitmap.close();
  return {
    decodeMs: t1 - t0,
    uploadMs: t3 - t1,
    uploadCallMs: t2 - t1,
    totalMs: t3 - t0,
    copiedBytes: copiedBytes("platform", image),
  };
}

async function wasm(decoder: WasmDecoder, image: Image): Promise<Sample> {
  const t0 = performance.now();
  const px = decoder.decode(image.bytes, image.kind);
  const t1 = performance.now();
  device.queue.writeTexture(
    { texture: texture(px.width, px.height) },
    px.rgba as Uint8Array<ArrayBuffer>,
    { bytesPerRow: px.width * 4, rowsPerImage: px.height },
    [px.width, px.height],
  );
  const t2 = performance.now();
  await device.queue.onSubmittedWorkDone();
  const t3 = performance.now();
  decoder.release();
  return {
    decodeMs: t1 - t0,
    uploadMs: t3 - t1,
    uploadCallMs: t2 - t1,
    totalMs: t3 - t0,
    copiedBytes: copiedBytes("wasm", image),
  };
}

/** A worker holding one set's images, asked one image at a time. */
class DecodeWorker {
  private constructor(private readonly worker: Worker) {}

  static async start(
    module: WebAssembly.Module,
    images: Image[],
  ): Promise<{ worker: DecodeWorker; startMs: number; moduleStartMs: number }> {
    const t0 = performance.now();
    const w = new Worker(new URL("./image-decode/worker.ts", import.meta.url), {
      type: "module",
    });
    const worker = new DecodeWorker(w);
    const ready = (await worker.ask({
      op: "init",
      module,
      images: images.map((i) => ({ bytes: i.bytes, kind: i.kind })),
    })) as { startMs: number };
    return {
      worker,
      startMs: performance.now() - t0,
      moduleStartMs: ready.startMs,
    };
  }

  ask(message: unknown): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      this.worker.onmessage = (event: MessageEvent) => {
        const data = event.data as Record<string, unknown>;
        if (data.op === "error") {
          reject(new Error(String(data.message)));
        } else {
          resolve(data);
        }
      };
      this.worker.onerror = (event) => reject(new Error(event.message));
      this.worker.postMessage(message);
    });
  }

  stop(): void {
    this.worker.terminate();
  }
}

async function platformWorker(
  worker: DecodeWorker,
  index: number,
  image: Image,
): Promise<Sample> {
  const t0 = performance.now();
  const r = (await worker.ask({ op: "platform", index })) as {
    bitmap: ImageBitmap;
    decodeMs: number;
  };
  const t1 = performance.now();
  device.queue.copyExternalImageToTexture(
    { source: r.bitmap },
    { texture: texture(r.bitmap.width, r.bitmap.height) },
    [r.bitmap.width, r.bitmap.height],
  );
  const t2 = performance.now();
  await device.queue.onSubmittedWorkDone();
  const t3 = performance.now();
  r.bitmap.close();
  return {
    decodeMs: r.decodeMs,
    uploadMs: t3 - t1,
    uploadCallMs: t2 - t1,
    totalMs: t3 - t0,
    copiedBytes: copiedBytes("platformWorker", image),
  };
}

async function wasmWorker(
  worker: DecodeWorker,
  index: number,
  image: Image,
): Promise<Sample> {
  const t0 = performance.now();
  const r = (await worker.ask({ op: "wasm", index })) as {
    width: number;
    height: number;
    rgba: Uint8Array<ArrayBuffer>;
    decodeMs: number;
  };
  const t1 = performance.now();
  device.queue.writeTexture(
    { texture: texture(r.width, r.height) },
    r.rgba,
    { bytesPerRow: r.width * 4, rowsPerImage: r.height },
    [r.width, r.height],
  );
  const t2 = performance.now();
  await device.queue.onSubmittedWorkDone();
  const t3 = performance.now();
  return {
    decodeMs: r.decodeMs,
    uploadMs: t3 - t1,
    uploadCallMs: t2 - t1,
    totalMs: t3 - t0,
    copiedBytes: copiedBytes("wasmWorker", image),
  };
}

/** The texture's pixels, read back (rows padded to 256 bytes, then packed). */
async function readBack(
  t: GPUTexture,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const row = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: row * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    { texture: t },
    { buffer, bytesPerRow: row, rowsPerImage: height },
    [width, height],
  );
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const mapped = new Uint8Array(buffer.getMappedRange());
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    out.set(mapped.subarray(y * row, y * row + width * 4), y * width * 4);
  }
  buffer.unmap();
  buffer.destroy();
  return out;
}

function difference(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) {
    return { identical: false, differing: a.length, max: 255, sum: 0 };
  }
  let differing = 0;
  let max = 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i]! - b[i]!);
    if (d) {
      differing++;
      sum += d;
      if (d > max) {
        max = d;
      }
    }
  }
  return { identical: differing === 0, differing, max, sum };
}

/**
 * Decodes every image of a set both ways (and with both modules) and compares
 * the pixels the platform's decoder put in the texture with the module's.
 * Fills in each image's size.
 */
async function check(images: Image[], scalar: WasmDecoder, simd?: WasmDecoder) {
  let identical = 0;
  let simdSame = 0;
  let max = 0;
  let sum = 0;
  let channels = 0;
  let differing = 0;
  for (const image of images) {
    alive();
    const bitmap = await createImageBitmap(blobOf(image), BITMAP_OPTIONS);
    const t = texture(bitmap.width, bitmap.height);
    device.queue.copyExternalImageToTexture(
      { source: bitmap },
      { texture: t },
      [bitmap.width, bitmap.height],
    );
    const platformPixels = await readBack(t, bitmap.width, bitmap.height);
    bitmap.close();
    const px = scalar.decode(image.bytes, image.kind);
    image.width = px.width;
    image.height = px.height;
    const ours = px.rgba.slice();
    scalar.release();
    if (simd) {
      const s = simd.decode(image.bytes, image.kind);
      simdSame += difference(ours, s.rgba).identical ? 1 : 0;
      simd.release();
    }
    const d = difference(platformPixels, ours);
    identical += d.identical ? 1 : 0;
    max = Math.max(max, d.max);
    sum += d.sum;
    differing += d.differing;
    channels += ours.length;
  }
  return {
    images: images.length,
    identical,
    simdSameAsScalar: simd ? simdSame : null,
    maxChannelDifference: max,
    meanChannelDifference: channels ? sum / channels : 0,
    differingChannelShare: channels ? differing / channels : 0,
  };
}

const gc = () => (globalThis as { gc?: () => void }).gc?.();

function summary(samples: number[]) {
  const s = [...samples].sort((a, b) => a - b);
  const at = (q: number) =>
    s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
  return {
    reps: s.length,
    min: s[0]!,
    p10: at(0.1),
    median: at(0.5),
    p90: at(0.9),
  };
}
type Summary = ReturnType<typeof summary>;

/**
 * Which of two is faster on one step, by the ratio of medians (slower over
 * faster), or "can't tell" when the repetitions' 10th to 90th percentile
 * ranges overlap.
 */
function verdict(a: string, as: Summary, b: string, bs: Summary) {
  const overlap = as.p10 <= bs.p90 && bs.p10 <= as.p90;
  const faster = as.median <= bs.median ? a : b;
  const ratio =
    Math.max(as.median, bs.median) /
    Math.max(1e-9, Math.min(as.median, bs.median));
  return overlap
    ? { faster: "can't tell", ratio, overlap }
    : { faster, ratio, overlap };
}

async function measureSet(
  name: string,
  images: Image[],
  modules: { scalar: WebAssembly.Module; simd?: WebAssembly.Module },
  status: (text: string) => void,
) {
  const large = name.startsWith("texture");
  const reps = large ? settings.reps.textures : settings.reps.tiles;
  const warmup = large ? settings.warmup.textures : settings.warmup.tiles;
  const scalar = await WasmDecoder.load(modules.scalar);
  const simd = modules.simd ? await WasmDecoder.load(modules.simd) : undefined;
  const workerModule = modules.simd ?? modules.scalar;
  const { worker } = await DecodeWorker.start(workerModule, images);
  const ways = WAYS.filter((w) => w !== "wasmSimd" || simd);
  const run: Record<Way, (image: Image, index: number) => Promise<Sample>> = {
    platform: (image) => platform(image),
    wasm: (image) => wasm(scalar, image),
    wasmSimd: (image) => wasm(simd!, image),
    platformWorker: (image, i) => platformWorker(worker, i, image),
    wasmWorker: (image, i) => wasmWorker(worker, i, image),
  };
  const steps = ["decodeMs", "uploadMs", "uploadCallMs", "totalMs"] as const;
  const perRep = Object.fromEntries(
    ways.map((w) => [
      w,
      Object.fromEntries(steps.map((s) => [s, [] as number[]])),
    ]),
  ) as Record<Way, Record<(typeof steps)[number], number[]>>;
  const copied = {} as Record<Way, number>;
  try {
    for (let r = 0; r < warmup + reps; r++) {
      status(`${name}: repetition ${r + 1} of ${warmup + reps}`);
      for (let k = 0; k < ways.length; k++) {
        const way = ways[(k + r) % ways.length]!;
        gc();
        const sums = { decodeMs: 0, uploadMs: 0, uploadCallMs: 0, totalMs: 0 };
        let bytes = 0;
        for (let i = 0; i < images.length; i++) {
          alive();
          const s = await run[way](images[i]!, i);
          for (const step of steps) {
            sums[step] += s[step];
          }
          bytes += s.copiedBytes;
        }
        if (r >= warmup) {
          for (const step of steps) {
            perRep[way][step].push(sums[step] / images.length);
          }
        }
        copied[way] = bytes / images.length;
      }
      // Let the page breathe between repetitions.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    worker.stop();
  }
  const time = Object.fromEntries(
    ways.map((w) => [
      w,
      Object.fromEntries(steps.map((s) => [s, summary(perRep[w][s])])),
    ]),
  ) as Record<Way, Record<(typeof steps)[number], Summary>>;
  const bestWasm =
    simd && time.wasmSimd.decodeMs.median < time.wasm.decodeMs.median
      ? "wasmSimd"
      : "wasm";
  const compare = {
    decode: verdict(
      "platform",
      time.platform.decodeMs,
      bestWasm,
      time[bestWasm].decodeMs,
    ),
    upload: verdict(
      "platform",
      time.platform.uploadMs,
      bestWasm,
      time[bestWasm].uploadMs,
    ),
    mainThreadTotal: verdict(
      "platform",
      time.platform.totalMs,
      bestWasm,
      time[bestWasm].totalMs,
    ),
    workerTotal: verdict(
      "platformWorker",
      time.platformWorker.totalMs,
      "wasmWorker",
      time.wasmWorker.totalMs,
    ),
    simdDecode: simd
      ? verdict("wasm", time.wasm.decodeMs, "wasmSimd", time.wasmSimd.decodeMs)
      : null,
  };
  return {
    images: images.length,
    reps,
    warmup,
    perImageMs: time,
    copiedBytesPerImage: copied,
    compare,
    moduleMemoryBytes: {
      scalar: scalar.memoryBytes,
      simd: simd?.memoryBytes ?? null,
    },
  };
}

async function gzipBytes(bytes: Uint8Array): Promise<number> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

/**
 * The module's bytes with a custom section naming `nonce` appended. A custom
 * section changes nothing the module does, but it makes the bytes new, so the
 * engine compiles them again instead of reusing a module it already compiled
 * from the same bytes.
 */
function withNonce(bytes: Uint8Array, nonce: string): Uint8Array {
  const name = new TextEncoder().encode("cs1836-nonce");
  const payload = new TextEncoder().encode(nonce);
  const size = 1 + name.length + payload.length;
  if (size > 127) {
    throw new Error("the nonce is too long for a one-byte section size");
  }
  const out = new Uint8Array(bytes.byteLength + 2 + size);
  out.set(bytes);
  let at = bytes.byteLength;
  out[at++] = 0; // custom section
  out[at++] = size;
  out[at++] = name.length;
  out.set(name, at);
  out.set(payload, at + name.length);
  return out;
}

/**
 * The module's size and start, each repetition from new bytes (`withNonce`):
 * compile, instantiate, the first decode on the new instance (the engine
 * compiles a function lazily on its first call), and a worker's start.
 */
async function moduleStart(
  name: string,
  bytes: Uint8Array,
  first: Image,
  sample: Image[],
) {
  const compile: number[] = [];
  const instantiate: number[] = [];
  const firstDecode: number[] = [];
  const worker: number[] = [];
  const workerInstantiate: number[] = [];
  for (let r = 0; r < settings.startReps; r++) {
    const fresh = withNonce(
      bytes,
      `${name}-${r}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    gc();
    const t0 = performance.now();
    const module = await WebAssembly.compile(fresh as Uint8Array<ArrayBuffer>);
    const t1 = performance.now();
    const decoder = await WasmDecoder.load(module);
    const t2 = performance.now();
    decoder.decode(first.bytes, first.kind);
    const t3 = performance.now();
    decoder.release();
    compile.push(t1 - t0);
    instantiate.push(t2 - t1);
    firstDecode.push(t3 - t2);
    const again = await WebAssembly.compile(
      withNonce(
        bytes,
        `${name}-${r}-worker-${Math.random().toString(36).slice(2)}`,
      ) as Uint8Array<ArrayBuffer>,
    );
    const started = await DecodeWorker.start(again, sample);
    worker.push(started.startMs);
    workerInstantiate.push(started.moduleStartMs);
    started.worker.stop();
  }
  return {
    name,
    rawBytes: bytes.byteLength,
    gzipBytes: await gzipBytes(bytes),
    firstDecodeImage: `${first.name} (${first.kind}, ${first.width} × ${first.height})`,
    compileMs: summary(compile),
    instantiateMs: summary(instantiate),
    firstDecodeMs: summary(firstDecode),
    workerStartMs: summary(worker),
    workerInstantiateMs: summary(workerInstantiate),
  };
}

async function load() {
  const get = async (url: string) => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`${url}: ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  };
  const manifest = (await (
    await fetch("/image-decode/manifest.json", { cache: "no-store" })
  ).json()) as Manifest;
  if (!manifest.modules.includes("decoder")) {
    throw new Error(
      "The decoder isn't built: run node spikes/image-decode/build.mjs.",
    );
  }
  const moduleBytes: Record<string, Uint8Array> = {};
  for (const m of manifest.modules) {
    moduleBytes[m] = await get(`/image-decode/build/${m}.wasm`);
  }
  const sets: Record<string, Image[]> = {};
  for (const [set, files] of Object.entries(manifest.sets)) {
    if (files.length === 0) {
      continue;
    }
    sets[set] = [];
    for (const file of files) {
      sets[set].push({
        name: file,
        bytes: await get(`/image-decode/data/${set}/${file}`),
        kind: kindOf(file),
        width: 0,
        height: 0,
      });
    }
  }
  if (Object.keys(sets).length === 0) {
    throw new Error(
      "No images in the store: run node spikes/image-decode/fetch.mjs.",
    );
  }
  return { manifest, moduleBytes, sets };
}

let root: HTMLElement;

function setStatus(text: string): void {
  const status = root.querySelector<HTMLElement>(".status");
  if (status) {
    status.textContent = text;
  }
}

function fill(id: string, rows: string[][]): void {
  const table = root.querySelector<HTMLTableElement>(`[data-id="${id}"]`)!;
  table.replaceChildren();
  rows.forEach((row, r) => {
    const tr = table.insertRow();
    for (const cell of row) {
      const td = document.createElement(r === 0 ? "th" : "td");
      td.textContent = cell;
      tr.append(td);
    }
  });
}

function note(id: string, text: string): void {
  root.querySelector(`[data-id="${id}"]`)!.textContent = text;
}

const fmt = (n: number, digits = 2) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits });

const WAY_LABELS: Record<Way, string> = {
  platform: "Platform",
  wasm: "WebAssembly",
  wasmSimd: "WebAssembly, SIMD",
  platformWorker: "Platform, in a worker",
  wasmWorker: "WebAssembly, in a worker",
};

export async function runImageDecode(): Promise<unknown> {
  lost = undefined;
  setStatus("Loading the images and the decoder…");
  const { manifest, moduleBytes, sets } = await load();
  device = await gpu();
  const adapterInfo = (device as unknown as { adapterInfo?: GPUAdapterInfo })
    .adapterInfo;
  const modules = {
    scalar: await WebAssembly.compile(
      moduleBytes.decoder as Uint8Array<ArrayBuffer>,
    ),
    simd: moduleBytes["decoder-simd"]
      ? await WebAssembly.compile(
          moduleBytes["decoder-simd"] as Uint8Array<ArrayBuffer>,
        )
      : undefined,
  };
  try {
    setStatus("Comparing the pixels…");
    const checks: Record<string, Awaited<ReturnType<typeof check>>> = {};
    {
      const scalar = await WasmDecoder.load(modules.scalar);
      const simd = modules.simd
        ? await WasmDecoder.load(modules.simd)
        : undefined;
      for (const [set, images] of Object.entries(sets)) {
        checks[set] = await check(images, scalar, simd);
      }
    }
    fill("check", [
      [
        "Set",
        "Images",
        "Size",
        "Identical",
        "Largest difference",
        "Mean difference",
        "SIMD = scalar",
      ],
      ...Object.entries(checks).map(([set, c]) => [
        set,
        String(c.images),
        `${sets[set]![0]!.width} × ${sets[set]![0]!.height}`,
        `${c.identical} of ${c.images}`,
        String(c.maxChannelDifference),
        fmt(c.meanChannelDifference, 3),
        c.simdSameAsScalar === null
          ? "n/a"
          : `${c.simdSameAsScalar} of ${c.images}`,
      ]),
    ]);
    note(
      "check-note",
      "The platform's pixels read back from the texture, against the WebAssembly decoder's RGBA8, per 8-bit channel (0 to 255). " +
        "Both without color management or premultiplied alpha. PNG and lossless WebP should be identical; " +
        "JPEG and lossy WebP decoders may round their transforms and chroma upsampling differently.",
    );

    const results: Record<string, Awaited<ReturnType<typeof measureSet>>> = {};
    for (const [set, images] of Object.entries(sets)) {
      results[set] = await measureSet(set, images, modules, setStatus);
    }
    const wayRows: string[][] = [
      [
        "Set",
        "Way",
        "Decode, ms",
        "Upload, ms",
        "Upload call, ms",
        "Total, ms",
        "Bytes copied, KiB",
      ],
    ];
    for (const [set, r] of Object.entries(results)) {
      for (const way of Object.keys(r.perImageMs) as Way[]) {
        const t = r.perImageMs[way];
        wayRows.push([
          set,
          WAY_LABELS[way],
          fmt(t.decodeMs.median),
          fmt(t.uploadMs.median),
          fmt(t.uploadCallMs.median, 3),
          fmt(t.totalMs.median),
          fmt(r.copiedBytesPerImage[way] / 1024, 0),
        ]);
      }
    }
    fill("ways", wayRows);
    note(
      "ways-note",
      `Per image: the median over ${settings.reps.tiles} (tile sets) or ${settings.reps.textures} (texture sets) timed repetitions, after warm-up, of each repetition's mean. ` +
        "Upload: from the upload call to the queue's submitted work done. In a worker, decode is the worker's own time, and total runs from the page's request to the upload done. " +
        "Bytes copied: the image's bytes into its decoder, the pixels into the texture, and, for WebAssembly in a worker, the pixels out of the module's memory.",
    );
    const compareRows: string[][] = [["Set", "Step", "Faster", "By"]];
    for (const [set, r] of Object.entries(results)) {
      for (const [step, v] of Object.entries(r.compare)) {
        if (v) {
          compareRows.push([
            set,
            step,
            v.faster === "can't tell"
              ? "can't tell"
              : (WAY_LABELS[v.faster as Way] ?? v.faster),
            `${fmt(v.ratio, 2)}×`,
          ]);
        }
      }
    }
    fill("compare", compareRows);
    note(
      "compare-note",
      "The slower median over the faster. Against the platform, the faster of the two WebAssembly builds by decode time. " +
        "\"Can't tell\" when the repetitions' 10th to 90th percentile ranges overlap.",
    );

    setStatus("Timing the module's start…");
    const first = Object.values(sets)[0]![0]!;
    const start = [];
    for (const [name, bytes] of Object.entries(moduleBytes)) {
      start.push(await moduleStart(name, bytes, first, [first]));
    }
    fill("module", [
      [
        "Module",
        "Raw, KiB",
        "Gzip, KiB",
        "Compile, ms",
        "Instantiate, ms",
        "First decode, ms",
        "Worker start, ms",
      ],
      ...start.map((m) => [
        m.name,
        fmt(m.rawBytes / 1024, 1),
        fmt(m.gzipBytes / 1024, 1),
        fmt(m.compileMs.median),
        fmt(m.instantiateMs.median, 3),
        fmt(m.firstDecodeMs.median),
        fmt(m.workerStartMs.median),
      ]),
    ]);
    note(
      "module-note",
      `Medians of ${settings.startReps}, each from new bytes, so nothing is reused from an earlier compile. Compile: WebAssembly.compile from the bytes. ` +
        `First decode: the first image of the first set on the new instance, while the engine compiles each function on its first call (${first.name}). ` +
        "Worker start: a new module worker to its first answer, with the compiled module sent to it and instantiated there. The platform's decoder ships no code.",
    );
    setStatus("Done.");
    return {
      settings: {
        quick: settings === QUICK,
        reps: settings.reps,
        warmup: settings.warmup,
        startReps: settings.startReps,
        bitmapOptions: BITMAP_OPTIONS,
        workerModule: modules.simd ? "decoder-simd" : "decoder",
        gc: typeof (globalThis as { gc?: unknown }).gc === "function",
        adapter: adapterInfo
          ? {
              vendor: adapterInfo.vendor,
              architecture: adapterInfo.architecture,
            }
          : null,
      },
      inputs: Object.fromEntries(
        Object.entries(sets).map(([set, images]) => [
          set,
          {
            images: images.length,
            bytes: images.reduce((n, i) => n + i.bytes.byteLength, 0),
            pixels: images.reduce((n, i) => n + i.width * i.height, 0),
            sizes: [...new Set(images.map((i) => `${i.width}x${i.height}`))],
          },
        ]),
      ),
      sources: manifest.sources,
      check: checks,
      sets: results,
      module: start,
    };
  } finally {
    for (const t of textures.values()) {
      t.destroy();
    }
    textures.clear();
    device.destroy();
  }
}

export const harness: Harness = {
  mount(element, params) {
    root = element;
    settings = params.get("quick") === "1" ? QUICK : FULL;
    root.innerHTML = TEMPLATE;
    return { run: runImageDecode };
  },
};
