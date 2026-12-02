import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/toolchainEngines.test.ts",
    why: "reads the root manifest, the workspace file and the three docs that state the toolchain, and walks packages/ for each package's engines",
    inputs: [
      "package.json",
      "pnpm-workspace.yaml",
      "AGENTS.md",
      "README.md",
      "docs/hosts/packed-builds.md",
      "packages/*/package.json",
    ],
  },
] satisfies readonly Inputs[];
