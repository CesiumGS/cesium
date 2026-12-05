// CS-1880's crossing harness: the WebAssembly module's exports, typed, for
// the page (bench/framesCrossing.ts) and its worker. The module is
// cesium-runtime's bench example `crossing_wasm` (in its math crate's
// examples), built, never committed:
//
//   cargo build --release --offline --locked --target wasm32-unknown-unknown \
//     -p cesium-math --example crossing_wasm      (in cesium-runtime/)
//
// Test support: nothing under packages/ imports it.

/** Where the dev server serves the built module, from the repository's root. */
export const CROSSING_WASM =
  "/cesium-runtime/target/wasm32-unknown-unknown/release/examples/crossing_wasm.wasm";

/** The largest output column a run uses, in values (65,536 points of 3). */
export const OUT_VALUES = 65_536 * 3;

interface Exports {
  memory: WebAssembly.Memory;
  crossing_noop(): number;
  crossing_clear(): void;
  crossing_add_anchor(x: number, y: number, z: number): number;
  crossing_out(values: number): number;
  crossing_place_one(index: number, seconds: number): number;
  crossing_place_batch(count: number, seconds: number): number;
  crossing_points(index: number, seconds: number, count: number): number;
}

/** The module, with its anchors added and its output column reserved. */
export interface Crossing {
  readonly noop: () => number;
  readonly placeOne: (index: number, seconds: number) => number;
  readonly placeBatch: (count: number, seconds: number) => number;
  readonly points: (index: number, seconds: number, count: number) => number;
  /** The output column, as a view into the module's memory. */
  readonly view: () => Float64Array;
}

/**
 * Fetches and instantiates the module, adds each anchor (x, y, z in
 * meters, Earth-fixed, three values each) and reserves the output column.
 * Refuses, saying how to build it, when the module isn't there.
 */
export async function instantiateCrossing(
  url: string,
  anchors: Float64Array,
): Promise<Crossing> {
  const response = await fetch(url, { cache: "no-store" });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.includes("wasm")) {
    throw new Error(
      `no crossing module at ${url} (${response.status}): build it in cesium-runtime/ with cargo build --release --offline --locked --target wasm32-unknown-unknown -p cesium-math --example crossing_wasm`,
    );
  }
  const { instance } = await WebAssembly.instantiate(
    await response.arrayBuffer(),
  );
  const x = instance.exports as unknown as Exports;
  x.crossing_clear();
  for (let i = 0; i < anchors.length; i += 3) {
    x.crossing_add_anchor(anchors[i]!, anchors[i + 1]!, anchors[i + 2]!);
  }
  // Reserved once, before any timing, so memory doesn't grow and the view
  // stays attached.
  const at = x.crossing_out(OUT_VALUES);
  let view = new Float64Array(x.memory.buffer, at, OUT_VALUES);
  return {
    noop: x.crossing_noop,
    placeOne: x.crossing_place_one,
    placeBatch: x.crossing_place_batch,
    points: x.crossing_points,
    view: () => {
      if (view.buffer !== x.memory.buffer) {
        view = new Float64Array(x.memory.buffer, at, OUT_VALUES);
      }
      return view;
    },
  };
}
