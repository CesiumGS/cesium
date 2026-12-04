// What a host plugs a modeling kernel in with (docs/design/breps-and-geometry-queries.md, the
// kernel interface, as an input only): a `KernelAdapter` per kernel, registered
// by name with `KernelHost` (`KernelHostOptions.kernels`). The engine holds
// SMLib's adapter (`smlibAdapter`); any other kernel is the host's own module,
// as the CSG example's Open CASCADE adapter is. Provisional: the API review
// decides where it is exported.
import type { BrepForm } from "./form.ts";
import type {
  BooleanOperation,
  Placement,
  Primitive,
} from "./kernelProtocol.ts";

/** A solid a kernel owns. `delete` frees it, and may be called twice. */
export interface KernelSolid {
  delete(): void;
}

/** The primitives every kernel makes the same way, m. */
export interface KernelPrimitives<S extends KernelSolid = KernelSolid> {
  box(origin: ArrayLike<number>, size: ArrayLike<number>): S;
  cylinder(base: ArrayLike<number>, radius: number, height: number): S;
  sphere(center: ArrayLike<number>, radius: number): S;
  cone(
    base: ArrayLike<number>,
    radiusBase: number,
    radiusTop: number,
    height: number,
  ): S;
  torus(center: ArrayLike<number>, major: number, minor: number): S;
}

/** A solid as the engine's render form, with the leaf tag of each face (-1 for none). */
export interface KernelBrep {
  form: BrepForm;
  faceTags: Int32Array;
}

/** A kernel once its module is loaded: what the host asks of it, in a worker or in-process. */
export interface LoadedKernel<S extends KernelSolid = KernelSolid> {
  readonly primitives: KernelPrimitives<S>;
  /** The solid turned and moved as `placement` says. May return a new solid, taking the one given. */
  place(solid: S, placement: Placement): S;
  /** Tags the faces of `solid` with `tag`. Returns the solid to go on with. */
  tag(solid: S, tag: number): S;
  /** Combines two solids into one, taking both: each is deleted or becomes the result. */
  combine(operation: BooleanOperation, a: S, b: S): S;
  /**
   * Combines two solids into a new one and leaves both as they were, so a
   * solid can be an operand again. Where a kernel has it, the host keeps
   * solids from one evaluation to the next, and an edit re-makes only what it
   * changed.
   */
  combineKeeping?(operation: BooleanOperation, a: S, b: S): S;
  /** The solid as the render form. The solid is left as it was. */
  toForm(solid: S): KernelBrep;
  /**
   * `toForm` for evaluations, one after another: a kernel that keeps what it
   * converted of the last solid takes the faces the next one shares from it.
   * Where it is absent, the host uses `toForm`.
   */
  toFormReusing?(solid: S): KernelBrep;
  /** How many faces the last `toFormReusing` took from its cache, not converted again. */
  reused?(): number;
  /** The solids of a STEP file, in meters, for the host to free. Only where the adapter `readsStep`. */
  importStep?(bytes: Uint8Array): S[];
  /** A second owner of a kept STEP part, for a recipe's `step` leaf. Only where the adapter `readsStep`. */
  clone?(solid: S): S;
  /** Frees what the kernel keeps between calls (a cache). Called when the host ends. */
  release?(): void;
}

/** A modeling kernel a host registers under a name. */
export interface KernelAdapter<S extends KernelSolid = KernelSolid> {
  /** The kernel's name in stages and errors ("SMLib"). */
  readonly label: string;
  /** Whether `importStep` and `clone` are there: whether a recipe may have `step` leaves and the kernel imports STEP files. */
  readonly readsStep: boolean;
  /**
   * Loads the module. The host calls it when a request first needs the
   * kernel and keeps what it returns; after a failure it calls it again.
   * `url` is what a `load` request named, if any.
   */
  load(url?: string): Promise<LoadedKernel<S>>;
}

/** Builds a primitive on a kernel. */
export function makePrimitive<S extends KernelSolid>(
  kernel: KernelPrimitives<S>,
  p: Primitive,
): S {
  switch (p.kind) {
    case "box":
      return kernel.box(p.origin, p.size);
    case "cylinder":
      return kernel.cylinder(p.base, p.radius, p.height);
    case "sphere":
      return kernel.sphere(p.center, p.radius);
    case "cone":
      return kernel.cone(p.base, p.radiusBase, p.radiusTop, p.height);
    case "torus":
      return kernel.torus(p.center, p.major, p.minor);
  }
}
