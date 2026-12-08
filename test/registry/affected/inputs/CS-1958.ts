import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeNotices.test.ts",
    why: "reads the runtime's committed third-party notices, its lockfile and manifest, and the license files that carry the notices",
    inputs: [
      "cesium-runtime/wasm/THIRD-PARTY-NOTICES.md",
      "cesium-runtime/Cargo.lock",
      "cesium-runtime/wasm/package.json",
      "LICENSE.md",
      "packages/core/LICENSE.md",
    ],
  },
] satisfies readonly Inputs[];
