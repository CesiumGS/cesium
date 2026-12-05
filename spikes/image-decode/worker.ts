// CS-1836's decode worker, as a viewer's decode job runs off the page's
// thread. It holds a set's recorded images (they land in a worker when
// fetched), decodes one when asked, and hands the result to the page:
//
//   - platform: createImageBitmap, the ImageBitmap transferred (no copy the
//     page makes), as 2.0's glTF parse does in its worker today;
//   - wasm: the WebAssembly decoder, the pixels copied out of the module's
//     memory and the copy transferred, as a runtime job's output must be when
//     the module's memory isn't shared.
//
// Messages in: {op: "init", module, images} once per set, then
// {op: "platform" | "wasm", index}. Out: {op: "ready", startMs}, then one
// reply per request with the worker's own decode time.
import { MEDIA_TYPE, WasmDecoder, type Kind } from "./decoder.ts";

interface Image {
  bytes: Uint8Array;
  kind: Kind;
}

let images: Image[] = [];
let decoder: WasmDecoder | undefined;

const scope = self as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
};

scope.onmessage = async (event: MessageEvent) => {
  const m = event.data as
    | { op: "init"; module: WebAssembly.Module; images: Image[] }
    | { op: "platform" | "wasm"; index: number };
  try {
    if (m.op === "init") {
      const t0 = performance.now();
      decoder = await WasmDecoder.load(m.module);
      images = m.images;
      scope.postMessage({ op: "ready", startMs: performance.now() - t0 });
      return;
    }
    const image = images[m.index]!;
    if (m.op === "platform") {
      const t0 = performance.now();
      const bitmap = await createImageBitmap(
        new Blob([image.bytes as Uint8Array<ArrayBuffer>], {
          type: MEDIA_TYPE[image.kind],
        }),
        { colorSpaceConversion: "none", premultiplyAlpha: "none" },
      );
      const decodeMs = performance.now() - t0;
      scope.postMessage({ op: "platform", bitmap, decodeMs }, [bitmap]);
      return;
    }
    const t0 = performance.now();
    const pixels = decoder!.decode(image.bytes, image.kind);
    const t1 = performance.now();
    const rgba = pixels.rgba.slice();
    decoder!.release();
    const t2 = performance.now();
    scope.postMessage(
      {
        op: "wasm",
        width: pixels.width,
        height: pixels.height,
        rgba,
        decodeMs: t1 - t0,
        copyOutMs: t2 - t1,
      },
      [rgba.buffer],
    );
  } catch (error) {
    scope.postMessage({ op: "error", message: String(error) });
  }
};
