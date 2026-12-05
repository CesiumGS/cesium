// CS-1836: the WebAssembly decoder (decoder/src/lib.rs) as the page and the
// worker call it: the image's bytes copied into the module's memory, decoded
// to RGBA8 there, and the pixels handed back as a view over that memory, with
// no copy, until the next decode or `release()`.

/** The decoder's image kinds (decoder/src/lib.rs). */
export const KIND = { png: 1, jpeg: 2, webp: 3 } as const;
export type Kind = keyof typeof KIND;

/** The media type of each kind, as the viewer's platform decoder takes it. */
export const MEDIA_TYPE: Record<Kind, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** The kind of a recorded file, by its extension. */
export function kindOf(file: string): Kind {
  if (/\.png$/i.test(file)) {
    return "png";
  }
  if (/\.jpe?g$/i.test(file)) {
    return "jpeg";
  }
  if (/\.webp$/i.test(file)) {
    return "webp";
  }
  throw new Error(`not an image this spike reads: ${file}`);
}

interface Exports {
  memory: WebAssembly.Memory;
  image_alloc(len: number): number;
  image_free(ptr: number, len: number): void;
  decode(kind: number, ptr: number, len: number): number;
  out_ptr(): number;
  out_len(): number;
  out_width(): number;
  out_height(): number;
  release(): void;
}

const ERRORS = ["ok", "unknown kind", "decode failed", "too large", "format"];

/** One decoded image: RGBA8, straight alpha, rows top to bottom. */
export interface Pixels {
  width: number;
  height: number;
  /** A view over the module's memory, valid until the next decode. */
  rgba: Uint8Array;
}

export class WasmDecoder {
  private input = { ptr: 0, len: 0 };

  private constructor(private readonly exports: Exports) {}

  static async load(module: WebAssembly.Module): Promise<WasmDecoder> {
    const instance = await WebAssembly.instantiate(module, {});
    return new WasmDecoder(instance.exports as unknown as Exports);
  }

  /** The module's memory, in bytes (its high-water mark). */
  get memoryBytes(): number {
    return this.exports.memory.buffer.byteLength;
  }

  /**
   * Copies `bytes` into the module's memory and decodes them. The input block
   * is reused and grows as needed, so a decode allocates only its pixels.
   */
  decode(bytes: Uint8Array, kind: Kind): Pixels {
    const e = this.exports;
    if (this.input.len < bytes.byteLength) {
      if (this.input.ptr) {
        e.image_free(this.input.ptr, this.input.len);
      }
      this.input = {
        ptr: e.image_alloc(bytes.byteLength),
        len: bytes.byteLength,
      };
    }
    new Uint8Array(e.memory.buffer, this.input.ptr, bytes.byteLength).set(
      bytes,
    );
    const status = e.decode(KIND[kind], this.input.ptr, bytes.byteLength);
    if (status !== 0) {
      throw new Error(
        `the decoder refused a ${kind} image: ${ERRORS[status] ?? status}`,
      );
    }
    return {
      width: e.out_width(),
      height: e.out_height(),
      rgba: new Uint8Array(e.memory.buffer, e.out_ptr(), e.out_len()),
    };
  }

  /** Frees the last decode's pixels. */
  release(): void {
    this.exports.release();
  }
}
