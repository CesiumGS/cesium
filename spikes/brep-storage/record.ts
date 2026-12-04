// The NURBS a converter gave `BrepBuilder`, kept beside the form it built, so
// the same model can be stored both ways: as the form's rational Bézier
// patches (what BENTLEY_brep stores today) and as the NURBS they were split
// from (CS-576). The engine's converters (OCCT, SMLib, this spike's USD
// reader) each make their own builder, so this wraps the builder's methods
// while `recordNurbs` runs, rather than changing the engine. Spike code; not
// part of any package.
import {
  BrepBuilder,
  type BrepForm,
  type BrepUse,
  type NurbsCurve,
  type NurbsSurface,
} from "../../packages/core/src/brep/index.ts";

/**
 * What one form was made from. Each list runs in the form's own order and
 * holds the NURBS the builder split, or `null` where the form's entry wasn't
 * a NURBS (an analytic surface, a straight edge, a two-point pcurve).
 */
export interface NurbsSource {
  /** Per surface of the form. */
  readonly surfaces: readonly (NurbsSurface | null)[];
  /** Per edge of the form: its 3D curve. */
  readonly edges: readonly (NurbsCurve | null)[];
  /** Per use of the form: its pcurve, in the use's direction. */
  readonly uses: readonly (NurbsCurve | null)[];
}

interface Recording {
  surfaces: (NurbsSurface | null)[];
  edges: (NurbsCurve | null)[];
  uses: (NurbsCurve | null)[];
}

const recordings = new WeakMap<BrepBuilder, Recording>();
const sources = new WeakMap<BrepForm, NurbsSource>();
let depth = 0;

const proto = BrepBuilder.prototype as unknown as {
  nurbsSurface: BrepBuilder["nurbsSurface"];
  edge: BrepBuilder["edge"];
  face: BrepBuilder["face"];
  build: BrepBuilder["build"];
};
const original = {
  nurbsSurface: proto.nurbsSurface,
  edge: proto.edge,
  face: proto.face,
  build: proto.build,
};

function recording(builder: BrepBuilder): Recording {
  let r = recordings.get(builder);
  if (!r) {
    r = { surfaces: [], edges: [], uses: [] };
    recordings.set(builder, r);
  }
  return r;
}

function isPoints(pcurve: BrepUse["pcurve"]): boolean {
  return Array.isArray(pcurve);
}

function install(): void {
  proto.nurbsSurface = function (this: BrepBuilder, surface, options) {
    const index = original.nurbsSurface.call(this, surface, options);
    const r = recording(this);
    while (r.surfaces.length < index) {
      r.surfaces.push(null);
    }
    r.surfaces[index] = surface;
    return index;
  };
  proto.edge = function (this: BrepBuilder, start, end, options) {
    const index = original.edge.call(this, start, end, options);
    const r = recording(this);
    while (r.edges.length < index) {
      r.edges.push(null);
    }
    r.edges[index] = options?.curve ?? null;
    return index;
  };
  proto.face = function (this: BrepBuilder, surface, loops, options) {
    const index = original.face.call(this, surface, loops, options);
    // The builder appends a face's uses in loop order, after its earlier
    // faces' uses, so the list's order is the form's use order.
    const r = recording(this);
    for (const loop of loops) {
      for (const use of loop) {
        r.uses.push(isPoints(use.pcurve) ? null : (use.pcurve as NurbsCurve));
      }
    }
    return index;
  };
  proto.build = function (this: BrepBuilder) {
    const form = original.build.call(this);
    const r = recording(this);
    const pad = <T>(list: (T | null)[], length: number): (T | null)[] => {
      const out = list.slice(0, length);
      while (out.length < length) {
        out.push(null);
      }
      return out;
    };
    sources.set(form, {
      surfaces: pad(r.surfaces, form.surfaceKind.length),
      edges: pad(r.edges, form.edgeVertices.length / 2),
      uses: pad(r.uses, form.useEdge.length),
    });
    return form;
  };
}

function uninstall(): void {
  proto.nurbsSurface = original.nurbsSurface;
  proto.edge = original.edge;
  proto.face = original.face;
  proto.build = original.build;
}

/**
 * Runs `make` with every `BrepBuilder` recording the NURBS it's given, so
 * `nurbsSourceOf` can answer for each form built meanwhile. Synchronous on
 * purpose: nothing else may build a form while the builder is wrapped.
 */
export function recordNurbs<T>(make: () => T): T {
  if (depth++ === 0) {
    install();
  }
  try {
    return make();
  } finally {
    if (--depth === 0) {
      uninstall();
    }
  }
}

/** The NURBS a form recorded under `recordNurbs` was built from; throws for any other form. */
export function nurbsSourceOf(form: BrepForm): NurbsSource {
  const source = sources.get(form);
  if (!source) {
    throw new Error(
      "nurbsSourceOf: this form wasn't built under recordNurbs (or a converter copied it)",
    );
  }
  return source;
}
