// The world's b-rep draw path joins on demand (CS-1709). A page that draws no
// b-rep needs none of `brep.ts` beside this file, nor the b-rep evaluation,
// GPU patches, tessellation and geometry it imports: this module is the seam.
// It imports nothing at run time but the dynamic `import()` below, so the
// world (`World.addBrep`, `World.removeBrep`) starts without the draw path.
// `test/coreEntryModules.test.ts` fails, naming the line, when a static import
// brings it back.
//
// `brep.ts` installs the draw path here when it is evaluated
// (`installBrepDrawPath`), as `transform/irPasses.ts` installs Cesium IR's
// passes (CS-794). What gives a page b-rep forms imports it for that effect:
// the b-rep subsystem (`brep/index.ts`, so `@cesium/core/brep`), the kernel
// client and the caps (`caps.ts`). The builder doesn't, since the workers
// use it and draw nothing; nor does the glTF reader, which runs in the
// content workers (a page that draws a model's `GltfAsset.breps` imports
// `@cesium/core/brep` or the caps entry; `loadBrepDrawPath()` is internal,
// and no entry exports it). So a page that adds a b-rep
// has loaded the draw path by then, and `World.addBrep` stays synchronous; a
// page that has none loads none of it.
import type { BrepForm } from "../../brep/form.ts";
import type { BrepHandle, BrepOptions, BrepWorld } from "./brep.ts";

export type { BrepHandle, BrepOptions } from "./brep.ts";

/** What the world calls to draw a b-rep and take it away (`brep.ts`). */
export interface BrepDrawPath {
  addBrep(world: BrepWorld, form: BrepForm, options?: BrepOptions): BrepHandle;
  removeBrep(world: BrepWorld, handle: BrepHandle): void;
}

let installed: BrepDrawPath | undefined;
let loading: Promise<BrepDrawPath> | undefined;

/** The draw path, or undefined until it has loaded. */
export function brepDrawPath(): BrepDrawPath | undefined {
  return installed;
}

/** Called by `brep.ts` when it is evaluated. */
export function installBrepDrawPath(path: BrepDrawPath): void {
  installed = path;
}

/**
 * The draw path for a synchronous caller (`World.addBrep`), which has no
 * fallback: it throws, saying how to load it, while it isn't loaded.
 */
export function requireBrepDrawPath(caller: string): BrepDrawPath {
  if (!installed) {
    throw new Error(
      `${caller}: the b-rep draw path isn't loaded. It loads with the b-rep ` +
        "entry (a value imported from @cesium/core/brep or cesium/brep, such " +
        "as BrepBuilder or SectionClient) and with the caps entry.",
    );
  }
  return installed;
}

/**
 * Loads the draw path (once; later calls share the answer). A failed load is
 * forgotten, so a later call tries again.
 */
export function loadBrepDrawPath(): Promise<BrepDrawPath> {
  if (installed) {
    return Promise.resolve(installed);
  }
  loading ??= import("./brep.ts").then(
    () => {
      if (!installed) {
        throw new Error("the b-rep draw path loaded but did not install");
      }
      return installed;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}
