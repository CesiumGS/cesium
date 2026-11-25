/**
 * What the engine does with a provider's own fetch (`ImageryProvider` and
 * `TerrainProvider`'s `fetchTile`, CS-810): it stops waiting the moment the
 * request is canceled, so a provider that ignores its signal, or whose
 * request never settles, can't keep its origin's request slot; and it
 * checks what comes back at run time, since a provider is outside code.
 */

/** An `AbortError`, as a canceled fetch rejects with. */
export function abortError(what: string): DOMException {
  return new DOMException(`${what} canceled`, "AbortError");
}

/**
 * Settles as `fetch()` does, or rejects with an `AbortError` as soon as
 * `signal` aborts, whatever the provider does with it. A value that
 * arrives after the abort goes to `late` (to close an image), and a late
 * rejection is dropped. `fetch` throwing synchronously rejects.
 */
export function untilAborted<T>(
  fetch: () => Promise<T>,
  signal: AbortSignal,
  what: string,
  late: (value: T) => void = () => {},
): Promise<T> {
  const pending = Promise.resolve().then(fetch);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(abortError(what));
      pending.then(late, () => {});
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (signal.aborted) {
          late(value);
          return;
        }
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/** Whether `value` is a decoded image (`ImageBitmap`, where there is one). */
export function isImageBitmap(value: unknown): value is ImageBitmap {
  return typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap;
}

/**
 * Encoded bytes as a `Blob`: an `ArrayBuffer`, a view of one, or a `Blob`;
 * undefined for anything else.
 */
export function bytesOf(value: unknown): Blob | undefined {
  if (value instanceof Blob) {
    return value;
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return new Blob([value as BlobPart]);
  }
  return undefined;
}

/**
 * An `ArrayBuffer` of `value`'s bytes: itself, or a copy of a view's;
 * undefined for anything else.
 */
export function arrayBufferOf(value: unknown): ArrayBuffer | undefined {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    const view = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    );
    return view.slice().buffer;
  }
  return undefined;
}
