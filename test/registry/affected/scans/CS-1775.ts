import type { Listed } from "../../../affected.ts";

export default [
  {
    file: "test/noRequestRender.test.ts",
    why: "builds a TypeScript program over the umbrella's public entries (scripts/surfaceMap.mjs finds them; the test names no path) and lists every public type's members",
    hand: true,
  },
] satisfies readonly Listed[];
