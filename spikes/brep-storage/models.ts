// The models CS-576 stores both ways, each with the NURBS its converter
// split (record.ts). Two sets, for two kinds of source:
//
// - NIST's STEP test models through Open CASCADE (setup's /step-samples/
//   and /occt/): real trimmed CAD parts, where most faces are analytic and
//   only some are B-splines. This is what a tiler from STEP would hold.
// - Solids made with SMLib (setup's /smlib/): every face a NURBS, analytic
//   ones included, as usd-brep's BrepArray stores them. This is what a tiler
//   from USD's B-reps would hold.
//
// And the USD path's round trip: an SMLib solid written as BrepArray text
// (usdWrite.ts) and read back with the subset reader and usdBrep.ts.
// Spike code; not part of any package.
import type { BrepForm } from "../../packages/core/src/brep/index.ts";
import type { OcctKernel } from "../../packages/core/src/brep/occt.ts";
import type {
  SmlibKernel,
  SmlibSolid,
} from "../../packages/core/src/brep/smlib.ts";
import { loadLayers, Stage } from "../usd-subset/compose.ts";
import { nurbsSourceOf, recordNurbs, type NurbsSource } from "./record.ts";
import {
  brepArrayPrims,
  readBrepArray,
  stageMetersPerUnit,
  type UsdBrepResult,
} from "./usdBrep.ts";
import { writeBrepArray } from "./usdWrite.ts";

export type ModelSet =
  "NIST STEP, through OCCT" | "SMLib solids" | "USD BrepArray";

export interface Model {
  readonly set: ModelSet;
  readonly name: string;
  readonly what: string;
  readonly forms: BrepForm[];
  readonly sources: NurbsSource[];
}

/** NIST's models, as examples/csg/stepFiles.ts names them; all four are in setup's store. */
export const STEP_MODELS: readonly {
  name: string;
  file: string;
  what: string;
}[] = [
  {
    name: "FTC-11",
    file: "nist_ftc_11_asme1_rb.stp",
    what: "a thin ring with rounded edges",
  },
  {
    name: "FTC-06",
    file: "nist_ftc_06_asme1_rd.stp",
    what: "a block with a notched top and small holes",
  },
  {
    name: "FTC-10",
    file: "nist_ftc_10_asme1_rb.stp",
    what: "a plate with a pocket, slots and lugs (one Bézier face)",
  },
  {
    name: "CTC-05",
    file: "nist_ctc_05_asme1_rd.stp",
    what: "a flanged base with bolt holes and a stepped post (nine Bézier faces)",
  },
];

/** A STEP file's solids through OCCT, recording the NURBS each form was split from. */
export function stepModel(
  kernel: OcctKernel,
  name: string,
  what: string,
  bytes: Uint8Array,
): Model {
  const solids = kernel.importStep(bytes);
  try {
    const forms = recordNurbs(() => solids.map((s) => kernel.toForm(s).form));
    return {
      set: "NIST STEP, through OCCT",
      name,
      what,
      forms,
      sources: forms.map(nurbsSourceOf),
    };
  } finally {
    solids.forEach((s) => s.delete());
  }
}

type Make = (k: SmlibKernel) => SmlibSolid;

const minus = (k: SmlibKernel, a: SmlibSolid, ...bs: SmlibSolid[]) =>
  bs.reduce((acc, b) => k.boolean("difference", acc, b), a);
const plus = (k: SmlibKernel, a: SmlibSolid, ...bs: SmlibSolid[]) =>
  bs.reduce((acc, b) => k.boolean("union", acc, b), a);

/** Three SMLib solids of the kinds CAD parts are made of, in meters. */
export const SMLIB_SHAPES: readonly {
  name: string;
  what: string;
  make: Make;
}[] = [
  {
    name: "Plate",
    what: "a 200 × 120 × 20 mm plate with six 16 mm holes",
    make: (k) =>
      minus(
        k,
        k.box([-0.1, -0.06, 0], [0.2, 0.12, 0.02]),
        ...[-0.07, 0, 0.07].flatMap((x) =>
          [-0.035, 0.035].map((y) => k.cylinder([x, y, -0.01], 0.008, 0.04)),
        ),
      ),
  },
  {
    name: "Flange",
    what: "a 120 mm flange with a 50 mm hub, a 30 mm bore and four bolt holes",
    make: (k) =>
      minus(
        k,
        plus(
          k,
          k.cylinder([0, 0, 0], 0.06, 0.015),
          k.cylinder([0, 0, 0.01], 0.025, 0.05),
        ),
        k.cylinder([0, 0, -0.01], 0.015, 0.08),
        ...[0, 1, 2, 3].map((i) =>
          k.cylinder(
            [
              0.045 * Math.cos((i * Math.PI) / 2),
              0.045 * Math.sin((i * Math.PI) / 2),
              -0.01,
            ],
            0.005,
            0.04,
          ),
        ),
      ),
  },
  {
    name: "Dome",
    what: "a 100 mm block with an 80 mm dome and a 20 mm vertical hole",
    make: (k) =>
      minus(
        k,
        plus(
          k,
          k.box([-0.05, -0.05, 0], [0.1, 0.1, 0.05]),
          k.sphere([0, 0, 0.05], 0.04),
        ),
        k.cylinder([0.025, 0.025, -0.01], 0.01, 0.12),
      ),
  },
];

/** An SMLib solid's form, recording its NURBS. */
export function smlibModel(
  kernel: SmlibKernel,
  shape: (typeof SMLIB_SHAPES)[number],
): Model {
  const solid = shape.make(kernel);
  try {
    const form = recordNurbs(() => kernel.toForm(solid).form);
    return {
      set: "SMLib solids",
      name: shape.name,
      what: shape.what,
      forms: [form],
      sources: [nurbsSourceOf(form)],
    };
  } finally {
    solid.delete();
  }
}

/** USD text read back: every BrepArray prim, through the subset reader, each form recording its NURBS. */
export async function readUsdText(
  text: string,
): Promise<{ results: UsdBrepResult[]; sources: NurbsSource[][] }> {
  const bytes = new TextEncoder().encode(text);
  return readUsdBytes(bytes);
}

/** As `readUsdText`, from a layer's bytes (USDA or USDC). */
export async function readUsdBytes(
  bytes: Uint8Array,
  name = "root.usda",
): Promise<{ results: UsdBrepResult[]; sources: NurbsSource[][] }> {
  const io = {
    read: (p: string) => Promise.resolve(p === name ? bytes : undefined),
    exists: (p: string) => Promise.resolve(p === name),
  };
  const stage = new Stage(await loadLayers(name, io), name);
  const root = stage.compose();
  const metersPerUnit = stageMetersPerUnit(stage);
  const results = brepArrayPrims(root).map((prim) =>
    recordNurbs(() => readBrepArray(prim, { metersPerUnit })),
  );
  return { results, sources: results.map((r) => r.forms.map(nurbsSourceOf)) };
}

/** A model's first form as BrepArray text, with or without UV trim curves. */
export function usdTextOf(model: Model, uvCurves: boolean): string {
  return writeBrepArray(model.name, model.forms[0]!, model.sources[0]!, {
    uvCurves,
  });
}
