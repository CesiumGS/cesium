/**
 * The sky data pack: a folder of a manifest, a point file and a background
 * file. The engine knows nothing of where the data came from; the manifest
 * lists its sources, credits and whether it may be distributed. A pack
 * built on a developer's machine says `distributable: false`, and builds
 * refuse to emit it (scripts/vitePluginSkyPack.ts).
 *
 * No GPU types here: the format, its checks, and the read-out into a
 * `StarField` (atmosphere/stars.ts), which runs in a worker.
 *
 * Point file: a 32-byte header (the 8-byte points magic, count u32, floats per star u32,
 * zeros), then little-endian float32, `STAR_FLOATS` per star, brightest
 * first. Background file: the background magic, size u32, faces u32 (6), levels u32,
 * zeros, then half floats, rgba, by face and then by level. The faces are
 * the star map's (+x, −x, +y, −y, +z, −z, rows down the image), linear
 * sRGB, cd/m².
 */
import { FetchError, httpError } from "../io/fetchFailure.ts";
import { STAR_FLOATS, type StarField } from "./stars.ts";

/**
 * The files' magics, as text. Built from character codes, so no built file
 * holds the magic as a literal: a check that looks for one finds a pack file,
 * never this code.
 */
const magic = (codes: number[]): string => String.fromCharCode(...codes);
export const POINTS_MAGIC: string = magic([67, 83, 75, 89, 80, 84, 83, 49]);
export const BACKGROUND_MAGIC: string = magic([67, 83, 75, 89, 66, 71, 48, 49]);
const HEADER_BYTES = 32;

/** The most stars a pack may hold. */
export const MAX_PACK_STARS = 4_000_000;
/** The largest background face, texels across. */
export const MAX_BACKGROUND_SIZE = 4096;

/** A pack that is wrong: the file and the field are in the message. */
export class SkyPackError extends Error {
  readonly file: string;
  readonly field: string;
  /**
   * `options.cause`: a request's `FetchError`, so its failure kind (a status,
   * a timeout's phase) reaches the job's reply (`failureOf`).
   */
  constructor(
    file: string,
    field: string,
    detail: string,
    options?: { cause?: FetchError },
  ) {
    super(`sky pack ${file}, ${field}: ${detail}`, options);
    this.name = "SkyPackError";
    this.file = file;
    this.field = field;
  }
}

/**
 * The manifest's `format`. Bump it with any change to what a pack holds or
 * what its keys are called (a rename counts), and `npm run sky -- build`
 * writes the new number; a pack built with an older one is reported as out of
 * date, never read through an alias (test/dataFormats.test.ts pins the keys).
 * 1 until 2026-11-19; 2 renamed `modelled` to `modeled`.
 */
export const SKY_PACK_FORMAT = 2;

/** The command that builds a pack in the current format. */
export const SKY_PACK_BUILD_COMMAND = "npm run sky -- build";

/** A pack built before the current format: the message says what to run. */
export class SkyPackOutOfDateError extends SkyPackError {
  /** What the manifest said, if it said: `undefined` when unreadable. */
  readonly found: number | undefined;
  constructor(found: number | undefined, detail: string) {
    super(MANIFEST, "format", detail);
    this.name = "SkyPackOutOfDateError";
    this.found = found;
    // The message is one plain sentence naming the dataset and the command.
    this.message = `sky pack: out of date, run \`${SKY_PACK_BUILD_COMMAND}\` (${detail}).`;
  }
}

/**
 * Whether a parsed manifest has the format this code reads: `undefined` if
 * so, else the reason, as text for the out-of-date message. A format newer
 * than ours is out of date too, from this checkout's side.
 */
export function skyPackFormatProblem(json: unknown): string | undefined {
  const format =
    typeof json === "object" && json !== null && !Array.isArray(json)
      ? (json as { format?: unknown }).format
      : undefined;
  if (format === SKY_PACK_FORMAT) {
    return undefined;
  }
  return typeof format === "number"
    ? `built as format ${format}, this code reads format ${SKY_PACK_FORMAT}`
    : `no format number in manifest.json, this code reads format ${SKY_PACK_FORMAT}`;
}

export interface SkyPackManifest {
  format: typeof SKY_PACK_FORMAT;
  name: string;
  /** False unless a person cleared it. */
  distributable: boolean;
  clearance?: { by: string; date: string; note: string };
  sources: ReadonlyArray<{
    name: string;
    url: string;
    credit: string;
    /** What its page says, with the date read. */
    terms: string;
  }>;
  /** Shown by the Viewer, as text. */
  credits: readonly string[];
  /** What is modeled rather than measured. */
  modeled: readonly string[];
  points: { file: string; count: number; floatsPerStar: 8 };
  background: {
    file: string;
    size: number;
    levels: number;
    /** cd/m². */
    meanLuminance: number;
    holdsFaintStars: boolean;
  };
  calibration?: Record<string, number>;
}

const MANIFEST = "manifest.json";

function record(value: unknown, file: string, field: string) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SkyPackError(file, field, "expected an object");
  }
  return value as Record<string, unknown>;
}

function text(o: Record<string, unknown>, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== "string") {
    throw new SkyPackError(MANIFEST, `${path}${key}`, "expected a string");
  }
  return v;
}

function strings(o: Record<string, unknown>, key: string): string[] {
  const v = o[key];
  if (!Array.isArray(v) || v.some((s) => typeof s !== "string")) {
    throw new SkyPackError(MANIFEST, key, "expected a list of strings");
  }
  return v as string[];
}

/** A file named in a manifest: a plain name, never a path. */
function fileName(o: Record<string, unknown>, path: string): string {
  const name = text(o, "file", path);
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name) || name.includes("..")) {
    throw new SkyPackError(
      MANIFEST,
      `${path}file`,
      "expected a plain file name",
    );
  }
  return name;
}

function count(
  o: Record<string, unknown>,
  key: string,
  path: string,
  max: number,
): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > max) {
    throw new SkyPackError(
      MANIFEST,
      `${path}${key}`,
      `expected a whole number from 0 to ${max}`,
    );
  }
  return v;
}

/**
 * Reads a manifest. A missing or non-boolean `distributable` reads as false
 * (a note is added to `notes`); anything else wrong throws a
 * `SkyPackError` naming the field.
 */
export function parseManifest(
  json: unknown,
  notes: string[] = [],
): SkyPackManifest {
  const problem = skyPackFormatProblem(json);
  if (problem !== undefined) {
    const format = (json as { format?: unknown } | null)?.format;
    throw new SkyPackOutOfDateError(
      typeof format === "number" ? format : undefined,
      problem,
    );
  }
  const o = record(json, MANIFEST, "(root)");
  const name = text(o, "name", "");
  let distributable = false;
  if (typeof o.distributable === "boolean") {
    distributable = o.distributable;
  } else {
    notes.push(
      `${MANIFEST}, distributable: missing or not a boolean, read as false`,
    );
  }
  let clearance: SkyPackManifest["clearance"];
  if (o.clearance !== undefined) {
    const c = record(o.clearance, MANIFEST, "clearance");
    clearance = {
      by: text(c, "by", "clearance."),
      date: text(c, "date", "clearance."),
      note: text(c, "note", "clearance."),
    };
  }
  if (!Array.isArray(o.sources)) {
    throw new SkyPackError(MANIFEST, "sources", "expected a list");
  }
  const sources = o.sources.map((s, i) => {
    const p = `sources[${i}].`;
    const r = record(s, MANIFEST, p.slice(0, -1));
    return {
      name: text(r, "name", p),
      url: text(r, "url", p),
      credit: text(r, "credit", p),
      terms: text(r, "terms", p),
    };
  });
  const points = record(o.points, MANIFEST, "points");
  const starCount = count(points, "count", "points.", MAX_PACK_STARS);
  if (points.floatsPerStar !== STAR_FLOATS) {
    throw new SkyPackError(
      MANIFEST,
      "points.floatsPerStar",
      `expected ${STAR_FLOATS}`,
    );
  }
  const bg = record(o.background, MANIFEST, "background");
  const size = count(bg, "size", "background.", MAX_BACKGROUND_SIZE);
  if (size < 1 || (size & (size - 1)) !== 0) {
    throw new SkyPackError(
      MANIFEST,
      "background.size",
      `${size} is not a power of two up to ${MAX_BACKGROUND_SIZE}`,
    );
  }
  const maxLevels = Math.log2(size) + 1;
  const levels = count(bg, "levels", "background.", maxLevels);
  if (levels < 1) {
    throw new SkyPackError(
      MANIFEST,
      "background.levels",
      "expected at least 1",
    );
  }
  const mean = bg.meanLuminance;
  if (typeof mean !== "number" || !Number.isFinite(mean) || mean < 0) {
    throw new SkyPackError(
      MANIFEST,
      "background.meanLuminance",
      "expected a number of at least 0",
    );
  }
  if (typeof bg.holdsFaintStars !== "boolean") {
    throw new SkyPackError(
      MANIFEST,
      "background.holdsFaintStars",
      "expected a boolean",
    );
  }
  let calibration: Record<string, number> | undefined;
  if (o.calibration !== undefined) {
    const c = record(o.calibration, MANIFEST, "calibration");
    calibration = {};
    for (const [k, v] of Object.entries(c)) {
      if (typeof v !== "number" || !Number.isFinite(v)) {
        throw new SkyPackError(
          MANIFEST,
          `calibration.${k}`,
          "expected a number",
        );
      }
      calibration[k] = v;
    }
  }
  return {
    format: SKY_PACK_FORMAT,
    name,
    distributable,
    ...(clearance ? { clearance } : {}),
    sources,
    credits: strings(o, "credits"),
    modeled: strings(o, "modeled"),
    points: {
      file: fileName(points, "points."),
      count: starCount,
      floatsPerStar: STAR_FLOATS,
    },
    background: {
      file: fileName(bg, "background."),
      size,
      levels,
      meanLuminance: mean,
      holdsFaintStars: bg.holdsFaintStars,
    },
    ...(calibration ? { calibration } : {}),
  };
}

function hasMagic(bytes: Uint8Array, magic: string): boolean {
  if (bytes.length < magic.length) {
    return false;
  }
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

/** Whether `bytes` start as a pack's point file or background file. */
export function isPackBinary(bytes: Uint8Array): boolean {
  return hasMagic(bytes, POINTS_MAGIC) || hasMagic(bytes, BACKGROUND_MAGIC);
}

/** The stars of a point file: checked for its header, length and values. */
export function readPoints(
  bytes: ArrayBuffer,
  manifest: SkyPackManifest,
): Float32Array {
  const file = manifest.points.file;
  if (bytes.byteLength < HEADER_BYTES) {
    throw new SkyPackError(
      file,
      "header",
      "the file is shorter than its header",
    );
  }
  if (!hasMagic(new Uint8Array(bytes, 0, 8), POINTS_MAGIC)) {
    throw new SkyPackError(file, "magic", `expected ${POINTS_MAGIC}`);
  }
  const header = new DataView(bytes);
  const n = header.getUint32(8, true);
  if (n !== manifest.points.count) {
    throw new SkyPackError(
      file,
      "count",
      `the file holds ${n} stars, the manifest ${manifest.points.count}`,
    );
  }
  if (header.getUint32(12, true) !== STAR_FLOATS) {
    throw new SkyPackError(file, "floatsPerStar", `expected ${STAR_FLOATS}`);
  }
  const expected = HEADER_BYTES + n * STAR_FLOATS * 4;
  if (bytes.byteLength !== expected) {
    throw new SkyPackError(
      file,
      "length",
      `${bytes.byteLength} bytes, expected ${expected}`,
    );
  }
  // Copied out of the file's buffer: its offset isn't 4-aligned in a view
  // over a transferred body, and the header stays out of the points.
  const points = new Float32Array(n * STAR_FLOATS);
  const view = new DataView(bytes, HEADER_BYTES);
  for (let i = 0; i < points.length; i++) {
    const v = view.getFloat32(i * 4, true);
    if (!Number.isFinite(v)) {
      throw new SkyPackError(
        file,
        "points",
        `star ${Math.floor(i / STAR_FLOATS)} holds a value that is not finite`,
      );
    }
    points[i] = v;
  }
  return points;
}

/** A half-precision float's bits as a number; NaN for infinity and NaN. */
function halfToFloat(bits: number): number {
  const exponent = (bits >> 10) & 0x1f;
  const mantissa = bits & 0x3ff;
  if (exponent === 31) {
    return Number.NaN;
  }
  const sign = bits & 0x8000 ? -1 : 1;
  if (exponent === 0) {
    return sign * mantissa * 2 ** -24;
  }
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

/** Texels of one background level, by the level's size. */
function levelSize(size: number, level: number): number {
  return Math.max(1, size >> level);
}

/** The bytes a background file of this size and level count holds. */
export function backgroundBytes(size: number, levels: number): number {
  let texels = 0;
  for (let l = 0; l < levels; l++) {
    texels += levelSize(size, l) ** 2;
  }
  return HEADER_BYTES + 6 * texels * 4 * 2;
}

/** The background: by face, then by level, rgba float32 (from half floats). */
export function readBackground(
  bytes: ArrayBuffer,
  manifest: SkyPackManifest,
): Float32Array[][] {
  const file = manifest.background.file;
  const { size, levels } = manifest.background;
  if (bytes.byteLength < HEADER_BYTES) {
    throw new SkyPackError(
      file,
      "header",
      "the file is shorter than its header",
    );
  }
  if (!hasMagic(new Uint8Array(bytes, 0, 8), BACKGROUND_MAGIC)) {
    throw new SkyPackError(file, "magic", `expected ${BACKGROUND_MAGIC}`);
  }
  const header = new DataView(bytes);
  if (
    header.getUint32(8, true) !== size ||
    header.getUint32(12, true) !== 6 ||
    header.getUint32(16, true) !== levels
  ) {
    throw new SkyPackError(
      file,
      "header",
      "size, faces or levels differ from the manifest's",
    );
  }
  const expected = backgroundBytes(size, levels);
  if (bytes.byteLength !== expected) {
    throw new SkyPackError(
      file,
      "length",
      `${bytes.byteLength} bytes, expected ${expected}`,
    );
  }
  const data = new DataView(bytes);
  let at = HEADER_BYTES;
  const faces: Float32Array[][] = [];
  for (let f = 0; f < 6; f++) {
    const face: Float32Array[] = [];
    for (let l = 0; l < levels; l++) {
      const n = levelSize(size, l) ** 2 * 4;
      const level = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const v = halfToFloat(data.getUint16(at, true));
        if (!Number.isFinite(v)) {
          throw new SkyPackError(
            file,
            "texels",
            `face ${f} level ${l} holds a value that is not finite at ${i}`,
          );
        }
        level[i] = v;
        at += 2;
      }
      face.push(level);
    }
    faces.push(face);
  }
  return faces;
}

/**
 * The most memory a pack's read may hold at its peak, bytes: the raw points
 * and their decoded copy, and the raw background with its float32 decode
 * (twice its size). A background of 4,096 texels with 4,000,000 stars is
 * over it; one of 2,048 is not.
 */
export const MAX_PACK_PEAK_BYTES = 2 * 2 ** 30;

/** The largest manifest read. */
export const MAX_MANIFEST_BYTES = 1 << 20;

/**
 * Reads a body as a stream into a buffer of the expected length (`exact`:
 * the body must fill it) or up to a limit. A mismatched Content-Length is
 * refused before any byte is read, and a body that passes the length is
 * canceled at once, so a response never grows past what the manifest says.
 */
async function readLimited(
  response: Response,
  expected: number,
  file: string,
  exact: boolean,
): Promise<ArrayBuffer> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    const n = Number(declared);
    if (exact ? n !== expected : n > expected) {
      throw new SkyPackError(
        file,
        "length",
        `Content-Length ${declared}, expected ${exact ? "" : "at most "}${expected}`,
      );
    }
  }
  const out = new Uint8Array(expected);
  let total = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (total + value.length > expected) {
      await reader.cancel();
      throw new SkyPackError(
        file,
        "length",
        `the body is longer than the expected ${expected} bytes`,
      );
    }
    out.set(value, total);
    total += value.length;
  }
  if (exact && total !== expected) {
    throw new SkyPackError(
      file,
      "length",
      `${total} bytes, expected ${expected}`,
    );
  }
  return total === expected ? out.buffer : out.buffer.slice(0, total);
}

/** What `loadSkyPack` gives: the manifest, its notes and the field. */
export interface LoadedSkyPack {
  manifest: SkyPackManifest;
  /** What was read leniently (a missing `distributable`). */
  notes: string[];
  field: StarField;
}

/**
 * A pack's manifest and the bytes of its two files, fetched and sized but
 * not yet read as numbers (`decodeSkyPack`): the network half of a load,
 * which the engine runs as an io job apart from the CPU half.
 */
export interface FetchedSkyPack {
  manifest: SkyPackManifest;
  /** What was read leniently (a missing `distributable`). */
  notes: string[];
  points: ArrayBuffer;
  background: ArrayBuffer;
}

/**
 * Reads a pack from its manifest's URL (or its folder's, ending in a slash).
 * A failed fetch or a bad file throws a `SkyPackError` naming the file.
 */
export async function loadSkyPack(
  url: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<LoadedSkyPack> {
  return decodeSkyPack(await fetchSkyPack(url, fetcher, signal));
}

/**
 * Fetches a pack's manifest, checks it, and fetches its two files at their
 * expected sizes. A failed fetch, a bad manifest or a file of the wrong
 * length throws a `SkyPackError` naming the file.
 */
export async function fetchSkyPack(
  url: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<FetchedSkyPack> {
  const manifestUrl = url.endsWith("/") ? `${url}${MANIFEST}` : url;
  const get = async (
    target: string,
    file: string,
    abort: AbortSignal | undefined = signal,
  ): Promise<Response> => {
    let response: Response;
    try {
      response = await fetcher(target, abort ? { signal: abort } : undefined);
    } catch (error) {
      if (abort?.aborted) {
        throw error;
      }
      // The fetch layer's failure (no URL in it) keeps its kind; another
      // fetcher's error isn't kept, since its message may name the URL.
      // For CS-147: so a foreign fetcher's network error reaches the job's
      // reply as "decode" (permanent), not "network".
      throw new SkyPackError(
        file,
        "fetch",
        "the request failed",
        error instanceof FetchError ? { cause: error } : undefined,
      );
    }
    if (!response.ok) {
      throw new SkyPackError(file, "fetch", `status ${response.status}`, {
        cause: httpError(response, `status ${response.status}`),
      });
    }
    return response;
  };
  let json: unknown;
  try {
    const text = new TextDecoder().decode(
      await readLimited(
        await get(manifestUrl, MANIFEST),
        MAX_MANIFEST_BYTES,
        MANIFEST,
        false,
      ),
    );
    json = JSON.parse(text);
  } catch (error) {
    if (error instanceof SkyPackError || signal?.aborted) {
      throw error;
    }
    // A manifest that doesn't parse at all is read as an old or damaged
    // pack: the fix is the same, a rebuild.
    throw new SkyPackOutOfDateError(
      undefined,
      "manifest.json is not valid JSON",
    );
  }
  const notes: string[] = [];
  const manifest = parseManifest(json, notes);
  const beside = (file: string) => new URL(file, manifestUrl).href;
  const pointsExpected = HEADER_BYTES + manifest.points.count * STAR_FLOATS * 4;
  const backgroundExpected = backgroundBytes(
    manifest.background.size,
    manifest.background.levels,
  );
  const peak = 2 * pointsExpected + 3 * backgroundExpected;
  if (peak > MAX_PACK_PEAK_BYTES) {
    throw new SkyPackError(
      MANIFEST,
      "points, background",
      `reading them would hold ${peak} bytes, over the ${MAX_PACK_PEAK_BYTES} allowed`,
    );
  }
  // One failed read cancels the other.
  const both = new AbortController();
  signal?.addEventListener("abort", () => both.abort(), { once: true });
  const read = (file: string, expected: number) =>
    get(beside(file), file, both.signal)
      .then((r) => readLimited(r, expected, file, true))
      .catch((error) => {
        both.abort();
        throw error;
      });
  const [points, background] = await Promise.all([
    read(manifest.points.file, pointsExpected),
    read(manifest.background.file, backgroundExpected),
  ]);
  return { manifest, notes, points, background };
}

/** Reads a fetched pack's two files (`readPoints`, `readBackground`) into its star field. */
export function decodeSkyPack(fetched: FetchedSkyPack): LoadedSkyPack {
  const { manifest, notes } = fetched;
  const points = readPoints(fetched.points, manifest);
  const backgroundLevels = readBackground(fetched.background, manifest);
  return {
    manifest,
    notes,
    field: {
      points,
      count: manifest.points.count,
      backgroundLevels,
      backgroundSize: manifest.background.size,
      holdsFaintStars: manifest.background.holdsFaintStars,
      meanBackground: manifest.background.meanLuminance,
    },
  };
}
