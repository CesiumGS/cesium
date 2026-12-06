// A worker thread for test/tileTableWorker.test.ts: the runtime's job types
// (cesium_runtime_jobs.js), loaded by Node's own loader with their pinned
// URL, over a stand-in for the WebAssembly module. The host's fetch answers
// the smallest WebAssembly module (its magic and version), which compiles;
// instantiating it makes the stand-in's exports, whose `alloc` grows the
// memory to the message's `pages` (64 KiB each) before the scale job runs.
// Each answer reports what the job types asked for: fetches, compiles, and
// each instance's memory, so a test can tell when an instance is dropped.
import { parentPort, workerData } from "node:worker_threads";

const asked = { fetches: 0, compiles: 0 };
const memories = [];
let pages = 1;

const compile = WebAssembly.compile;
WebAssembly.compile = (bytes) => {
  asked.compiles++;
  return compile(bytes);
};
WebAssembly.instantiate = async () => {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 4096 });
  memories.push(memory);
  return {
    exports: {
      memory,
      cesium_runtime_version: () => workerData.version,
      cesium_runtime_alloc: () => {
        const now = memory.buffer.byteLength / 65536;
        if (pages > now) {
          memory.grow(pages - now);
        }
        return 8;
      },
      cesium_runtime_free: () => {},
      // Factor 0 is refused (status 1), after the memory grew.
      cesium_runtime_scale_f32: (ptr, n, factor) => {
        const values = new Float32Array(memory.buffer, ptr, n);
        values.forEach((v, i) => (values[i] = v * factor));
        return factor === 0 ? 1 : 0;
      },
    },
  };
};

const context = {
  fetch: async () => {
    asked.fetches++;
    return new Response(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
  },
};

const jobs = await import(workerData.jobs);
parentPort.on("message", async (message) => {
  pages = message.pages;
  let answer;
  try {
    const out = await jobs.default(message.payload, context);
    answer = { ok: true, values: [...out.result.values] };
  } catch (error) {
    answer = { ok: false, error: String(error?.message ?? error) };
  }
  parentPort.postMessage({
    ...answer,
    ...asked,
    keep: jobs.KEEP_MEMORY_BYTES,
    memories: memories.map((m) => m.buffer.byteLength),
  });
});
parentPort.postMessage({ ready: true });
