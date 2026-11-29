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
import { FetchError } from "../io/fetchFailure.ts";
// Types only: Node's scripts import this module with type stripping
// (scripts/dataFormats.mjs), which the provider module's classes don't pass.
import type {
  DataResourceError,
  DataResourceProvider,
} from "../io/dataResources.ts";

/** Whether `error` is a provider's `DataResourceError` (by name: see above). */
const isDataResourceError = (error: unknown): error is DataResourceError =>
  error instanceof Error && error.name === "DataResourceError";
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

/**
 * How errors name a pack's two files: by their part, never by the names
 * the manifest gives, which are the pack's text.
 */
const POINTS_FILE = "points file";
const BACKGROUND_FILE = "background file";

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
        // The key is the manifest's text: not repeated.
        throw new SkyPackError(
          MANIFEST,
          "calibration",
          "expected every value to be a number",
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
  const file = POINTS_FILE;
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
  const file = BACKGROUND_FILE;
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
 * Reads `file` from `provider` into a buffer of the expected length
 * (`exact`: the file must fill it) or up to a limit. A stated size that
 * doesn't match is refused before any byte is read, and a read that passes
 * the length is stopped at once, so a file never grows past what the
 * manifest says. A provider's failure is a `SkyPackError` naming the file
 * by `label`.
 */
async function readLimited(
  provider: DataResourceProvider,
  file: string,
  expected: number,
  exact: boolean,
  signal: AbortSignal | undefined,
  /** How errors name the file (default `file`). */
  label: string = file,
): Promise<ArrayBuffer> {
  let bytes: Uint8Array;
  try {
    bytes = await provider.read(file, {
      signal,
      maxBytes: expected,
      onProgress: (received, total) => {
        if (
          received === 0 &&
          total !== undefined &&
          (exact ? total !== expected : total > expected)
        ) {
          throw new SkyPackError(
            label,
            "length",
            `a stated size of ${total}, expected ${exact ? "" : "at most "}${expected}`,
          );
        }
        if (received > expected) {
          throw new SkyPackError(
            label,
            "length",
            `the body is longer than the expected ${expected} bytes`,
          );
        }
      },
    });
  } catch (error) {
    if (error instanceof SkyPackError || signal?.aborted) {
      throw error;
    }
    // A request's failure keeps its kind (CS-145): a FetchError (a timeout,
    // a network failure) as it is, a status as an "http" failure. The text
    // is the engine's: a provider's own message may name a URL or a key.
    if (error instanceof FetchError) {
      throw new SkyPackError(label, "fetch", "the request failed", {
        cause: error,
      });
    }
    // A whole status only: a provider may set any value there.
    if (
      isDataResourceError(error) &&
      Number.isInteger(error.status) &&
      error.status! >= 100 &&
      error.status! <= 599
    ) {
      const detail = `status ${error.status}`;
      throw new SkyPackError(label, "fetch", detail, {
        cause: new FetchError({ kind: "http", status: error.status }, detail),
      });
    }
    throw new SkyPackError(
      label,
      "fetch",
      isDataResourceError(error) ? "refused" : "the request failed",
    );
  }
  if (bytes.byteLength > expected) {
    throw new SkyPackError(
      label,
      "length",
      `the body is longer than the expected ${expected} bytes`,
    );
  }
  if (exact && bytes.byteLength !== expected) {
    throw new SkyPackError(
      label,
      "length",
      `${bytes.byteLength} bytes, expected ${expected}`,
    );
  }
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : (bytes.slice().buffer as ArrayBuffer);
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
 * Reads a pack from `provider` (CS-808): its manifest, `manifest` (default
 * `manifest.json`), and the files it lists beside it (`fetchSkyPack`), then
 * reads them into a star field (`decodeSkyPack`).
 */
export async function loadSkyPack(
  provider: DataResourceProvider,
  signal?: AbortSignal,
  manifest: string = MANIFEST,
): Promise<LoadedSkyPack> {
  return decodeSkyPack(await fetchSkyPack(provider, signal, manifest));
}

/**
 * Reads a pack's manifest from `provider`, checks it, and reads its two
 * files beside it at their expected sizes, whatever serves them. A failed
 * read, a bad manifest or a file of the wrong length throws a
 * `SkyPackError` naming the file (the manifest's own, or "points file" and
 * "background file": never a name the manifest gives).
 */
export async function fetchSkyPack(
  provider: DataResourceProvider,
  signal?: AbortSignal,
  manifest_: string = MANIFEST,
): Promise<FetchedSkyPack> {
  const folder = manifest_.slice(0, manifest_.lastIndexOf("/") + 1);
  let json: unknown;
  try {
    const text = new TextDecoder().decode(
      await readLimited(provider, manifest_, MAX_MANIFEST_BYTES, false, signal),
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
  const beside = (file: string) => `${folder}${file}`;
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
  // Each read is named by its part, never by the name the manifest gives.
  const read = (file: string, label: string, expected: number) =>
    readLimited(
      provider,
      beside(file),
      expected,
      true,
      both.signal,
      label,
    ).catch((error) => {
      both.abort();
      throw error;
    });
  const [points, background] = await Promise.all([
    read(manifest.points.file, POINTS_FILE, pointsExpected),
    read(manifest.background.file, BACKGROUND_FILE, backgroundExpected),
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
