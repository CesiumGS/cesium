import type { Inputs } from "../../../affected.ts";

export default [
  {
    file: "test/runtimeTimeChannelRecord.test.ts",
    why: "reads cesium-runtime's time side channel record, which the time-channel crate writes, and checks it against @cesium/time's IntervalSet and CesiumJS 1.x's SampledProperty",
    inputs: ["cesium-runtime/crates/time-channel/vectors/time-channel.txt"],
  },
  {
    file: "test/runtimeTimeChannel.test.ts",
    why: "runs the runtime's WebAssembly package (the module and its job types) on worker threads through the decoder host fixture, and checks its columns against the time side channel record",
    inputs: [
      "cesium-runtime/wasm/**",
      "cesium-runtime/crates/time-channel/vectors/time-channel.txt",
      "packages/core/package.json",
      "test/fixtures/sources/**",
    ],
  },
] satisfies readonly Inputs[];
