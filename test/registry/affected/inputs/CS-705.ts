import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/dynoWorkCssRules.test.ts",
    why: "walks Dyno's views folder for the Work page's modules and reads them and the stylesheets they import as text, to check that each class they name has a CSS rule",
    inputs: ["bench/suite/views/**", "bench/suite/dyno.css"],
  },
] satisfies readonly Inputs[];
