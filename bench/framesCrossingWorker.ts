// CS-1880's crossing harness, its worker side (bench/framesCrossing.ts):
// the same WebAssembly module on a worker, as CS-1649's session would run
// it. The page sends the anchors once, then one message a tick; the worker
// places that many anchors at the tick's time in one batch and sends the
// matrices back, transferred. Test support: nothing under packages/ imports it.
import { instantiateCrossing, type Crossing } from "./framesCrossingWasm.ts";

type Message =
  | { kind: "start"; wasm: string; anchors: Float64Array }
  | { kind: "tick"; seconds: number; count: number };

let crossing: Crossing | undefined;

self.onmessage = async (event: MessageEvent<Message>) => {
  const message = event.data;
  try {
    if (message.kind === "start") {
      crossing = await instantiateCrossing(message.wasm, message.anchors);
      self.postMessage({ kind: "started" });
      return;
    }
    if (!crossing) {
      throw new Error("a tick before the module started");
    }
    const { count, seconds } = message;
    if (crossing.placeBatch(count, seconds) !== 0) {
      throw new Error(`the module refused a batch of ${count}`);
    }
    const out = crossing.view().slice(0, count * 16);
    self.postMessage({ kind: "placed", out }, [out.buffer]);
  } catch (error) {
    self.postMessage({
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
