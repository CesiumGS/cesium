import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/browserIonEntry.test.ts",
    why: "builds the browser build and an ion entry apart from the packages' sources, which it doesn't import, and runs both",
    inputs: [
      "packages/cesium/src/**",
      "packages/core/src/**",
      "packages/ion/src/**",
      "scripts/build/**",
    ],
  },
  {
    file: "test/ionFixtureApp.test.ts",
    why: "Vite reads the fixture app and the packages' sources it builds; no read in the test's text names them",
    hand: true,
    inputs: [
      "test/fixtures/ionApp/**",
      "packages/cesium/src/**",
      "packages/core/src/**",
      "packages/ion/src/**",
    ],
  },
] satisfies readonly Inputs[];
