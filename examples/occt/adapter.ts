// Open CASCADE as a kernel a host plugs into the engine's kernel host
// (CS-1674; the owner, 2026-11-30): a `KernelAdapter` with nothing in the
// engine behind it. The worker entry (kernelWorker.ts) registers it by name
// with `serveKernelHost`, and the page's `KernelClient` asks for "occt".
import type { KernelAdapter } from "../../packages/core/src/brep/kernelAdapter.ts";
import { ExtractCache, OcctKernel, type OcctSolid } from "./occt.ts";

/** The name this adapter is registered under, and a request's `kernel`. */
export const OCCT_KERNEL = "occt";

/**
 * Open CASCADE as an adapter. `load` makes the kernel (default: the build the
 * dev server serves at /occt/, from the setup store); tests pass their own.
 */
export function occtAdapter(
  load: (url?: string) => Promise<OcctKernel> = (url) => OcctKernel.load(url),
): KernelAdapter<OcctSolid> {
  return {
    label: "Open CASCADE",
    readsStep: true,
    load: async (url) => {
      const kernel = await load(url);
      // The faces and edges of the last solid converted, for the next.
      const extract = new ExtractCache();
      return {
        primitives: kernel,
        place: (solid, placement) => kernel.place(solid, placement),
        tag: (solid, tag) => kernel.tag(solid, tag),
        // A boolean makes a new solid and leaves its operands.
        combineKeeping: (operation, a, b) => kernel.boolean(operation, a, b),
        combine: (operation, a, b) => {
          try {
            return kernel.boolean(operation, a, b);
          } finally {
            a.delete();
            b.delete();
          }
        },
        toForm: (solid) => kernel.toForm(solid),
        toFormReusing: (solid) => kernel.toForm(solid, { cache: extract }),
        reused: () => extract.reused,
        importStep: (bytes) => kernel.importStep(bytes),
        clone: (solid) => kernel.clone(solid),
        release: () => extract.release(),
      };
    },
  };
}
