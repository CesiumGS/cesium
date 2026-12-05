import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/viteValueGuard.test.ts",
    why: "reads vite.config.ts for the guard's setup file, which every Vitest project inherits",
    inputs: ["vite.config.ts"],
  },
] satisfies readonly Inputs[];
