// What a content worker accepts from a file (CS-969). Content is untrusted
// input, and a few kilobytes can state sizes, counts and graphs that no real
// tile needs: an accessor of four billion elements, a node graph that fans
// out to 2^40 visits, an image of a million pixels a side. So every number a
// file states for itself is checked before anything is allocated or looped
// over for it: it is a whole number, at or below a named limit, and at or
// below what the bytes present can hold. Past that, one work budget per
// content, as the USD reader's (spikes/usd-subset/budget.ts, CS-913), is
// charged before each allocation and in each loop the file drives, so the
// sum of all of them is bounded too.
//
// A refusal names the limit, never the file's content: its message is fixed
// for each limit, so it can go into logs and the inspector as it is. The
// watchdog (`workerWatchdog.ts`) bounds what these miss.

/** The bytes one unit of the work budget stands for; also about 50 ns of loop work. */
export const WORK_UNIT_BYTES = 16;

/**
 * The work one content may cost: 2 GiB of charged allocation, or about six
 * seconds of the loops it drives. A large honest glTF (a 200 MB city block)
 * decodes to a few hundred megabytes; one image at MAX_IMAGE_DIMENSION a
 * side is 1 GiB of RGBA8, so it fits, and two don't.
 */
export const MAX_CONTENT_WORK = 2 ** 31 / WORK_UNIT_BYTES;

/** Nodes in a glTF's scene graph. Large BIM exports have tens of thousands. */
export const MAX_GLTF_NODES = 2 ** 20;

/** How deep a glTF's node tree goes. Real scenes are a few tens deep. */
export const MAX_GLTF_DEPTH = 1024;

/** Buffers and images one glTF names: each can be a fetch. */
export const MAX_GLTF_RESOURCES = 4096;

/** Elements in one accessor or one meshopt-compressed buffer view. */
export const MAX_ACCESSOR_COUNT = 2 ** 28;

/** A meshopt-compressed buffer view's byte stride: EXT_meshopt_compression allows at most 256. */
export const MAX_MESHOPT_STRIDE = 256;

/**
 * Features in a property table, a batch table or an i3dm: feature IDs pass
 * through 32-bit floats, which hold whole numbers exactly up to 2^24.
 */
export const MAX_FEATURES = 2 ** 24;

/**
 * B-reps in one glTF's BENTLEY_brep extension (src/brep/BENTLEY_brep.md):
 * at most one per primitive in practice, and each copies about 30 arrays,
 * each its own buffer to transfer.
 */
export const MAX_BREPS = 2 ** 14;

/** Elements in one fixed-length array property, per feature. */
export const MAX_ARRAY_ELEMENTS = 2 ** 16;

/**
 * An image's width or height, read from its header before it is decoded
 * (PNG, JPEG, GIF, WebP, BMP, KTX2): the largest 2D texture common
 * adapters create (WebGPU's `maxTextureDimension2D` is at least 8192).
 */
export const MAX_IMAGE_DIMENSION = 16384;

/** Mip levels in a KTX2 image: a full chain at MAX_IMAGE_DIMENSION has 15. */
export const MAX_IMAGE_LEVELS = 15;

/** A count or size a file states that one of the limits above refuses. */
export class ContentLimitError extends Error {
  override readonly name = "ContentLimitError";
  /** The limit's constant, as `MAX_GLTF_NODES`; `BYTES_PRESENT` for a count past the bytes that hold it. */
  readonly limit: string;
  constructor(limit: string, message: string) {
    // The name goes in the message: a worker's error crosses as its message.
    super(`ContentLimitError: ${message}`);
    this.limit = limit;
  }
}

/** A limit: its constant's name, its value, and what it counts. */
interface Limit {
  readonly name: string;
  readonly max: number;
  readonly what: string;
}

export const LIMITS = {
  nodes: { name: "MAX_GLTF_NODES", max: MAX_GLTF_NODES, what: "glTF nodes" },
  depth: {
    name: "MAX_GLTF_DEPTH",
    max: MAX_GLTF_DEPTH,
    what: "glTF node depth",
  },
  resources: {
    name: "MAX_GLTF_RESOURCES",
    max: MAX_GLTF_RESOURCES,
    what: "glTF buffers or images",
  },
  accessor: {
    name: "MAX_ACCESSOR_COUNT",
    max: MAX_ACCESSOR_COUNT,
    what: "accessor elements",
  },
  meshoptStride: {
    name: "MAX_MESHOPT_STRIDE",
    max: MAX_MESHOPT_STRIDE,
    what: "meshopt byte stride",
  },
  features: { name: "MAX_FEATURES", max: MAX_FEATURES, what: "features" },
  breps: { name: "MAX_BREPS", max: MAX_BREPS, what: "BENTLEY_brep b-reps" },
  arrayElements: {
    name: "MAX_ARRAY_ELEMENTS",
    max: MAX_ARRAY_ELEMENTS,
    what: "array property elements",
  },
  imageSize: {
    name: "MAX_IMAGE_DIMENSION",
    max: MAX_IMAGE_DIMENSION,
    what: "image width or height",
  },
  imageLevels: {
    name: "MAX_IMAGE_LEVELS",
    max: MAX_IMAGE_LEVELS,
    what: "image mip levels",
  },
} as const satisfies Record<string, Limit>;

/**
 * `n` as a count within `limit`: a whole number from 0 to its value. Refuses
 * anything else (a fraction, a string, a negative number, a huge one) by
 * the limit's name.
 */
export function checkCount(n: unknown, limit: Limit): number {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
    throw new ContentLimitError(
      limit.name,
      `${limit.what} must be a whole number of at least 0`,
    );
  }
  if (n > limit.max) {
    throw new ContentLimitError(
      limit.name,
      `${limit.what} past ${limit.name} (${limit.max})`,
    );
  }
  return n;
}

/**
 * Checks that `length` bytes at `offset` lie within `available` bytes,
 * before they are read or allocated for. `what` is fixed text from the
 * caller ("accessor", "property table column"), never from the file.
 */
export function checkFits(
  offset: number,
  length: number,
  available: number,
  what: string,
): void {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > available
  ) {
    throw new ContentLimitError(
      "BYTES_PRESENT",
      `${what} needs more bytes than the content holds`,
    );
  }
}

/**
 * One content's work budget. Every allocation the file sizes is charged
 * by its bytes before it happens (`bytes`), and every loop the file drives
 * by its steps (`steps`); past MAX_CONTENT_WORK, the charge throws.
 */
export class ContentBudget {
  readonly limit: number;
  private left: number;
  constructor(limit = MAX_CONTENT_WORK) {
    this.limit = limit;
    this.left = limit;
  }

  /** Units spent so far. */
  get spent(): number {
    return this.limit - Math.max(0, this.left);
  }

  /** Spends `units`; throws past the limit, and on every charge after. */
  charge(units: number): void {
    // A NaN or negative charge (a count read wrongly) spends everything.
    this.left -= units >= 0 ? units : Infinity;
    if (!(this.left >= 0)) {
      throw new ContentLimitError(
        "MAX_CONTENT_WORK",
        `decoding past MAX_CONTENT_WORK (${this.limit} units of ${WORK_UNIT_BYTES} bytes)`,
      );
    }
  }

  /** Spends for `n` bytes about to be allocated: one unit per WORK_UNIT_BYTES, by division (a size past 2^32 mustn't wrap). */
  bytes(n: number): void {
    this.charge(1 + Math.ceil(n / WORK_UNIT_BYTES));
  }

  /** Spends for `n` steps of a loop the file drives. */
  steps(n: number): void {
    this.charge(n);
  }
}

/** An image's stated size, read from its header. */
export interface ImageSize {
  width: number;
  height: number;
}

/**
 * The width and height an image's header states, for PNG, JPEG, GIF, WebP
 * and BMP, or undefined for anything else or a header too short to read.
 * Reads only the header (and, for JPEG, the segment lengths up to the
 * frame header), so it costs nothing next to a decode.
 */
export function imageSize(bytes: Uint8Array): ImageSize | undefined {
  const n = bytes.byteLength;
  const view = new DataView(bytes.buffer, bytes.byteOffset, n);
  const ascii = (at: number, text: string) =>
    at + text.length <= n &&
    [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  // PNG: the signature, then IHDR's width and height (big-endian).
  if (n >= 24 && ascii(1, "PNG\r\n\x1a\n") && bytes[0] === 0x89) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  // GIF: the logical screen, and every frame's descriptor, since decoders
  // grow the canvas to fit a frame larger than the screen.
  if (n >= 10 && (ascii(0, "GIF87a") || ascii(0, "GIF89a"))) {
    return gifSize(bytes, view);
  }
  // BMP: the info header's width and height (a negative height is top-down).
  if (n >= 26 && ascii(0, "BM")) {
    return {
      width: Math.abs(view.getInt32(18, true)),
      height: Math.abs(view.getInt32(22, true)),
    };
  }
  // WebP: the first chunk after "WEBP" says which bitstream, and where its size is.
  if (n >= 30 && ascii(0, "RIFF") && ascii(8, "WEBP")) {
    if (ascii(12, "VP8 ")) {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    if (ascii(12, "VP8L")) {
      const bits = view.getUint32(21, true);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    if (ascii(12, "VP8X")) {
      const u24 = (at: number) =>
        bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
      return { width: u24(24) + 1, height: u24(27) + 1 };
    }
    return undefined;
  }
  // JPEG: walk the segments to the first frame header (SOF0 to SOF15, but
  // not DHT, JPG or DAC). Each step moves forward at least two bytes.
  if (n >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 4 <= n) {
      if (bytes[at] !== 0xff) {
        return undefined;
      }
      const marker = bytes[at + 1]!;
      if (marker === 0xff) {
        at++; // fill byte
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
        at += 2; // a marker with no length
        continue;
      }
      const length = view.getUint16(at + 2);
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        if (at + 9 > n) {
          return undefined;
        }
        return {
          height: view.getUint16(at + 5),
          width: view.getUint16(at + 7),
        };
      }
      if (length < 2) {
        return undefined;
      }
      at += 2 + length;
    }
    return undefined;
  }
  return undefined;
}

/**
 * A GIF's size: the largest of its logical screen and each frame's extent
 * (left + width, top + height), walking the blocks. Each step moves forward
 * at least one byte, so the walk is linear in the file. A stream that ends
 * early gives what was read so far.
 */
function gifSize(bytes: Uint8Array, view: DataView): ImageSize {
  const n = bytes.byteLength;
  let width = view.getUint16(6, true);
  let height = view.getUint16(8, true);
  const packed = bytes[10] ?? 0;
  let at = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0);
  /** Skips data sub-blocks (a length byte, then that many bytes) to the terminator. */
  const skipSubBlocks = () => {
    while (at < n) {
      const length = bytes[at]!;
      at += 1 + length;
      if (length === 0) {
        return;
      }
    }
  };
  while (at < n) {
    const block = bytes[at]!;
    if (block === 0x2c) {
      // Image descriptor: left, top, width, height, packed.
      if (at + 10 > n) {
        break;
      }
      width = Math.max(
        width,
        view.getUint16(at + 1, true) + view.getUint16(at + 5, true),
      );
      height = Math.max(
        height,
        view.getUint16(at + 3, true) + view.getUint16(at + 7, true),
      );
      const local = bytes[at + 9]!;
      at += 10 + (local & 0x80 ? 3 * 2 ** ((local & 7) + 1) : 0);
      at += 1; // the LZW minimum code size
      skipSubBlocks();
    } else if (block === 0x21) {
      at += 2; // the introducer and the extension's label
      skipSubBlocks();
    } else {
      break; // the trailer (0x3b), or a stream this walk doesn't follow
    }
  }
  return { width, height };
}

/**
 * Checks an image before it is decoded: its header must state a size, each
 * side at most MAX_IMAGE_DIMENSION, and its decoded RGBA8 pixels are
 * charged to `budget`. An image whose size can't be read from its header
 * is refused: a decoder would size its pixels from whatever it states.
 */
export function checkImage(bytes: Uint8Array, budget: ContentBudget): void {
  const size = imageSize(bytes);
  if (!size) {
    throw new ContentLimitError(
      LIMITS.imageSize.name,
      "an image whose size can't be read from its header (PNG, JPEG, GIF, WebP or BMP)",
    );
  }
  checkImageSize(size.width, size.height, budget);
}

/** Checks a stated image size against MAX_IMAGE_DIMENSION, and charges its RGBA8 pixels. */
export function checkImageSize(
  width: number,
  height: number,
  budget: ContentBudget,
): void {
  checkCount(width, LIMITS.imageSize);
  checkCount(height, LIMITS.imageSize);
  budget.bytes(width * height * 4);
}

/** KTX2's identifier, the first 12 bytes of every KTX2 file. */
const KTX2_IDENTIFIER = [
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
];

/**
 * Checks a KTX2 image's header before it is parsed or transcoded: its width
 * and height at most MAX_IMAGE_DIMENSION, depth, layers and faces of a 2D
 * texture, at most MAX_IMAGE_LEVELS levels; its transcoded RGBA8 levels
 * (a full chain is under 4/3 of the base level) are charged to `budget`.
 */
export function checkKtx2(bytes: Uint8Array, budget: ContentBudget): void {
  if (
    bytes.byteLength < 48 ||
    KTX2_IDENTIFIER.some((byte, i) => bytes[i] !== byte)
  ) {
    throw new ContentLimitError(
      "BYTES_PRESENT",
      "a KTX2 image needs more bytes than the content holds",
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(20, true);
  const height = view.getUint32(24, true);
  const depth = view.getUint32(28, true);
  const layers = view.getUint32(32, true);
  const faces = view.getUint32(36, true);
  const levels = view.getUint32(40, true);
  if (depth > 1 || layers > 1 || faces > 6) {
    throw new ContentLimitError(
      LIMITS.imageSize.name,
      "a KTX2 image with depth or array layers (a 2D texture or a cube has neither)",
    );
  }
  checkCount(levels, LIMITS.imageLevels);
  checkCount(width, LIMITS.imageSize);
  checkCount(height, LIMITS.imageSize);
  budget.bytes(Math.max(faces, 1) * width * Math.max(height, 1) * 4 * (4 / 3));
}
