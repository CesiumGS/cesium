// A worker thread for test/stylingRuntime.test.ts and
// test/runtimeSourceFramework.test.ts: the content worker's
// decoder host (packages/core/src/io/workerDecoders.ts), as worker.ts builds
// it, with a host `fetch` for each job (`DecoderContext.fetch`) and no
// usable global one. A job that reaches for the global `fetch` fails here,
// as the seam test (test/fetchSeam.test.ts) fails it in the source.
//
// The host answers a few URLs, and refuses any other:
//   data:…                               its own bytes
//   https://runtime.test/missing.wasm    404
//   https://runtime.test/flaky.wasm      503 once, then the real module
//   https://runtime.test/real.wasm       the real module (counted in
//                                        `workerData.fetches`, if given)
// `workerData.wasm` is the real module, as a data: URL. Each answer is
// counted, and `{ type: "test:requests" }` reports the URLs asked, so a test
// can tell which module a job asked for.
import { parentPort, workerData } from "node:worker_threads";
import { WorkerDecoders } from "../../../packages/core/src/io/workerDecoders.ts";
import { WorkerWasmModules } from "../../../packages/core/src/io/workerWasm.ts";

const hostFetch = globalThis.fetch;
globalThis.fetch = () => {
  throw new Error("a job used the global fetch, not its context's");
};

const asked = [];
let flaky = 0;
const fetchFor = () => async (url) => {
  asked.push(String(url));
  if (url.startsWith("data:")) {
    return hostFetch(url);
  }
  if (url === "https://runtime.test/missing.wasm") {
    return new Response(null, { status: 404 });
  }
  if (url === "https://runtime.test/flaky.wasm") {
    return flaky++ === 0
      ? new Response(null, { status: 503 })
      : hostFetch(workerData.wasm);
  }
  if (url === "https://runtime.test/real.wasm") {
    // Counted across threads when the test passes a counter.
    if (workerData.fetches) {
      Atomics.add(workerData.fetches, 0, 1);
    }
    return hostFetch(workerData.wasm);
  }
  throw new Error("the host refuses this request");
};

// With `workerData.share`, the pool compiles a module once for all its
// threads (`DecoderContext.wasmModule`, CS-2004), as worker.ts does.
const shared = workerData.share
  ? new WorkerWasmModules((message) => parentPort.postMessage(message))
  : undefined;
const decoders = new WorkerDecoders(
  undefined,
  fetchFor,
  shared ? (url, compile) => shared.get(url, compile) : undefined,
);
const controllers = new Map();
parentPort.on("message", (data) => {
  if (shared?.settle(data) || decoders.handleLoad(data)) {
    return;
  }
  if (data.type === "test:requests") {
    parentPort.postMessage({ id: data.id, ok: true, result: asked.slice() });
    return;
  }
  if (data.type === "cancel") {
    controllers.get(data.id)?.abort();
    return;
  }
  if (!decoders.has(data.type)) {
    parentPort.postMessage({
      id: data.id,
      ok: false,
      error: `Unknown request type "${data.type}"`,
    });
    return;
  }
  const controller = new AbortController();
  controllers.set(data.id, controller);
  void decoders
    .run(data, controller.signal, (reply, transfer) =>
      parentPort.postMessage(reply, transfer),
    )
    .finally(() => controllers.delete(data.id));
});
