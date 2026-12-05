import type { NameFragment } from "../types.ts";

// USD's B-reps and healing as a module (CS-304): `BrepSource.fromUsd` and the
// tolerance healer are pure functions over plain data, and the healing seam's
// interfaces carry forms and reports.
export default {
  brep: {
    local: `
      BrepSource toleranceHealer
    `,
    type: `
      BrepHealChange BrepHealContext BrepHealReport BrepHealResult BrepHealer
      FromUsdOptions ToleranceHealerOptions UsdBrepRead UsdBrepRefusal
      UsdBrepResult UsdPrimLike
    `,
  },
} satisfies NameFragment;
