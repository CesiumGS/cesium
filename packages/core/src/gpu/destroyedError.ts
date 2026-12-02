// What a promise rejects with when what it waits for is destroyed first
// (CS-1723): `Engine.pipelinesReady` and `Engine.whenReady`.

/**
 * The rejection for a wait that a destroy ended: a `DOMException` named
 * `"AbortError"`, the web platform's name for a canceled wait (what `fetch`
 * and an aborted `AbortSignal` reject with). A host tells a destroy from a
 * failure by `error.name === "AbortError"`, never by the message.
 */
export function destroyedError(message: string): DOMException {
  return new DOMException(message, "AbortError");
}
