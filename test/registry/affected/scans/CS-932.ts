import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/packedReadmes.test.ts",
    why: "reads every package manifest under packages/ and tools/ and the README each packs, to keep setup, Dyno and Open CASCADE out of them",
  },
] satisfies readonly Listed[];
