import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/publishedConstructors.test.ts",
    why: "emits every package's declarations from their sources and compiles consumer probes of each class's constructor over them",
  },
] satisfies readonly Listed[];
