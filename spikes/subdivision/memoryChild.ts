// CS-577: one process of memory.mjs. Converts one cage with one route, or
// with `baseline`, does everything but the conversion (builds the cage, and
// for OpenSubdiv loads and instantiates the module), then prints the
// process's own figures as one JSON line. memory.mjs bundles and runs it.
//
//   node memoryChild.js <ts|osd> <box|geodesic>:<n> <level> <run|baseline> [OpenSubdiv build folder]
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { getHeapStatistics } from "node:v8";
import { catmarkToBezier } from "./catmark.ts";
import { box, geodesic } from "./models.ts";
import { convert, loadOpenSubdiv } from "./opensubdiv.ts";

const [route, model, levelText, mode, folder] = process.argv.slice(2);
const [kind, sizeText] = (model ?? "").split(":");
const size = Number(sizeText);
const level = Number(levelText);
if (
  (route !== "ts" && route !== "osd") ||
  (kind !== "box" && kind !== "geodesic") ||
  !Number.isInteger(size) ||
  !Number.isInteger(level) ||
  (mode !== "run" && mode !== "baseline")
) {
  throw new Error(`usage: <ts|osd> <box|geodesic>:<n> <level> <run|baseline>`);
}
const mesh = kind === "box" ? box(size) : geodesic(size);

const out: Record<string, number | string> = {
  route,
  model: String(model),
  level,
  mode,
};
let instance:
  | Awaited<ReturnType<Awaited<ReturnType<typeof loadOpenSubdiv>>["instance"]>>
  | undefined;
if (route === "osd") {
  if (!folder) {
    throw new Error("the OpenSubdiv build folder is needed");
  }
  const base = `${pathToFileURL(folder).href}/`;
  const osd = await loadOpenSubdiv(base, async (url) => {
    const bytes = await readFile(new URL(url));
    return bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
  });
  instance = await osd.instance();
}
const start = performance.now();
if (mode === "run") {
  if (route === "ts") {
    const { patches, stats } = catmarkToBezier(mesh, level);
    out.patches = patches.count;
    out.typedArrayPeakBytes = stats.peakBytes;
  } else {
    const c = convert(instance!, mesh, level, 0);
    out.patches = c.patches.count;
    out.wasmMemoryBytes = c.memoryBytes;
    out.mallocPeakBytes = c.peakBytes;
  }
}
out.ms = performance.now() - start;
// ru_maxrss: the process's high-water resident set, which libuv reports in KiB.
out.maxRssBytes = process.resourceUsage().maxRSS * 1024;
const heap = getHeapStatistics();
out.jsHeapCommittedBytes = heap.total_heap_size;
out.jsHeapUsedBytes = heap.used_heap_size;
out.externalBytes = process.memoryUsage().external;
console.log(JSON.stringify(out));
