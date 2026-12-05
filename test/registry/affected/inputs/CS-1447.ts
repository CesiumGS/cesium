import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/ionTokenField.test.ts",
    why: "reads Dyno's stylesheet for the token field's mask rules, and the field's source for its input type",
    inputs: ["bench/suite/dyno.css", "bench/suite/IonTokenSettings.tsx"],
  },
] satisfies readonly Inputs[];
