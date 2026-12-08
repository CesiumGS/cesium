import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeDeny.test.ts",
    why: "reads cargo-deny's two policies, the script that pins its version, the fixtures it plants and CI's workflow (CS-2005)",
    inputs: [
      "cesium-runtime/deny.toml",
      "cesium-runtime/tools/cbindgen/deny.toml",
      "cesium-runtime/scripts/deny.mjs",
      "cesium-runtime/deny-fixtures/**",
      ".github/workflows/ci.yml",
    ],
  },
] satisfies readonly Inputs[];
