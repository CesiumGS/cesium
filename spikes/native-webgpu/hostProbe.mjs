// CS-1782: which of the host services 2.0's engine takes from a browser a
// given runtime has. It runs unchanged in Node, in Deno, and on a page (the
// Electron run evaluates `probeHost` in its window), and asks for no GPU
// device: it checks that `navigator.gpu` exists and, where it does, asks for
// an adapter and reports its name.
//
//   node spikes/native-webgpu/hostProbe.mjs
//   deno run spikes/native-webgpu/hostProbe.mjs
//
// Each entry names where the engine uses the service (README.md, "What a
// native host needs").

/* global Deno */

/** The services, each with a check that runs in any host. */
export const SERVICES = [
  ["navigator.gpu", () => typeof navigator !== "undefined" && !!navigator.gpu],
  ["GPUBufferUsage (WebGPU's globals)", () => typeof GPUBufferUsage !== "undefined"],
  ["Worker (module workers)", () => typeof Worker === "function"],
  ["fetch", () => typeof fetch === "function"],
  ["Blob", () => typeof Blob === "function"],
  ["URL.createObjectURL", () => typeof URL?.createObjectURL === "function"],
  ["WebAssembly.instantiate", () => typeof WebAssembly?.instantiate === "function"],
  ["OffscreenCanvas", () => typeof OffscreenCanvas === "function"],
  ["OffscreenCanvas 2D context", () => {
    if (typeof OffscreenCanvas !== "function") {return false;}
    return !!new OffscreenCanvas(1, 1).getContext("2d");
  }],
  ["createImageBitmap", () => typeof createImageBitmap === "function"],
  ["ImageData", () => typeof ImageData === "function"],
  ["requestAnimationFrame", () => typeof requestAnimationFrame === "function"],
  ["ResizeObserver", () => typeof ResizeObserver === "function"],
  ["devicePixelRatio", () => typeof globalThis.devicePixelRatio === "number"],
  ["document (DOM)", () => typeof document !== "undefined"],
  ["crypto.subtle", () => typeof crypto?.subtle?.digest === "function"],
  ["TextDecoder", () => typeof TextDecoder === "function"],
  ["SharedArrayBuffer", () => typeof SharedArrayBuffer === "function"],
  ["structuredClone", () => typeof structuredClone === "function"],
  ["performance.now", () => typeof performance?.now === "function"],
  ["indexedDB", () => typeof indexedDB !== "undefined"],
  ["sessionStorage", () => {
    try {
      return typeof sessionStorage !== "undefined" && !!sessionStorage;
    } catch {
      return false;
    }
  }],
];

/** Each service's presence, and the adapter's name where there is one. */
export async function probeHost() {
  const services = {};
  for (const [name, check] of SERVICES) {
    try {
      services[name] = check();
    } catch (error) {
      services[name] = `error: ${String(error)}`;
    }
  }
  let adapter = null;
  if (services["navigator.gpu"] === true) {
    const found = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    adapter = found
      ? {
          vendor: found.info?.vendor,
          architecture: found.info?.architecture,
          description: found.info?.description,
          features: [...found.features].length,
        }
      : "requestAdapter() gave null";
  }
  const runtime =
    typeof Deno !== "undefined"
      ? `Deno ${Deno.version.deno}`
      : typeof process !== "undefined" && process.versions?.electron
        ? `Electron ${process.versions.electron}`
        : typeof process !== "undefined" && process.versions?.node
          ? `Node ${process.versions.node}`
          : typeof navigator !== "undefined"
            ? navigator.userAgent
            : "unknown";
  return { runtime, services, adapter };
}

// Run as a script (Node or Deno), not when imported or evaluated on a page.
const asScript =
  typeof Deno !== "undefined"
    ? import.meta.main
    : typeof process !== "undefined" &&
      process.argv?.[1] &&
      import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (asScript) {
  console.log(JSON.stringify(await probeHost(), null, 2));
}
