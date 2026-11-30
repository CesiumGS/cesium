import type { Inputs } from "../../../affected.ts";

const CORE = "packages/core/src";
const SHADERS = `${CORE}/shaders`;

export default [
  {
    file: "test/dataResourcePins.test.ts",
    why: "reads draco3d's WebAssembly from node_modules to tamper with it (a dependency: a lockfile or manifest change runs the full suite); the pins it checks are in modules it imports",
    inputs: [],
  },
  {
    file: "test/styleOutputs.test.ts",
    why: "reads the styling runtime's design note to check StyleOutputs' interface field for field",
    inputs: ["docs/design/styling-runtime.md"],
  },
  {
    file: "test/decoderWasm.test.ts",
    why: "hashes the engine's own basis transcoder WebAssembly against its pin, and draco3d's from node_modules",
    inputs: ["packages/core/src/io/ThirdParty/basis_transcoder.wasm"],
  },
  {
    file: "test/registryFragments.test.ts",
    why: "reads the registries' own folders (and the API reference's rule fragments), to check the fragments' imports and to copy them into the throwaway repository where two branches merge",
    inputs: [
      "test/registry/**",
      "scripts/apiGroups/rules/**",
      "handbook/src/apiMap/**",
      "handbook/src/apiSources.ts",
    ],
  },
  {
    file: "test/dynoWorkAgents.test.ts",
    why: "reads hitld's own gate source (a lockfile change runs the full suite)",
    inputs: [],
  },
  {
    file: "test/affectedTests.test.ts",
    why: "names real paths as fixture changes, and runs git in a fixture repository",
    inputs: ["scripts/affectedTests.mjs"],
  },
  {
    file: "test/benchSnapshot.test.ts",
    why: "names the root's manifests and core's entry in the snapshots it makes",
    inputs: ["packages/core/src/index.ts", "vite.config.ts"],
  },
  {
    file: "test/centerPass.test.ts",
    why: "reads the df64 WGSL source as text",
    inputs: [`${CORE}/transform/df64Wgsl.ts`],
  },
  {
    file: "test/dynoCli.test.ts",
    why: "runs Dyno's command line as a process",
    inputs: ["bench/dyno.mjs", "bench/run.mjs", "bench/suite/**"],
  },
  {
    file: "test/dynoDevices.test.ts",
    why: "runs the Work API's run script as a process",
    inputs: ["bench/suite/workApiRun.mjs"],
  },
  {
    file: "test/dynoHeadlessToken.test.ts",
    why: "reads the token module and the Vite config as text",
    inputs: ["bench/suite/ionToken.ts", "vite.config.ts"],
  },
  {
    file: "test/dynoRunIdentity.test.ts",
    why: "runs the suite's command line as a process",
    inputs: ["bench/suite/**"],
  },
  {
    file: "test/dynoTokenRuns.test.ts",
    why: "runs Dyno's command line as a process",
    inputs: ["bench/dyno.mjs", "bench/suite/**"],
  },
  {
    file: "test/dynoWorkBudget.test.ts",
    why: "reads the live tracker (quarantined)",
    inputs: ["work/**"],
  },
  {
    file: "test/dynoWorkChanges.test.ts",
    why: "names work/ and README.md in the fixture repositories it makes",
    inputs: ["work/**"],
  },
  {
    file: "test/dynoWorkFlow.test.ts",
    why: "names work/items in the fixture repositories it makes",
    inputs: ["work/**"],
  },
  {
    file: "test/engineeringExports.test.ts",
    why: "reads four crs files as text (it imports them only as types)",
    inputs: [
      "packages/crs/src/engineering/crs.ts",
      "packages/crs/src/engineering/proj.ts",
      "packages/crs/src/engineering/wkt2.ts",
      "packages/crs/src/index.ts",
    ],
  },
  {
    file: "test/framesExplorerOverlays.test.ts",
    why: "reads the explorer's overlays as text",
    inputs: ["examples/frames-explorer/overlays.ts"],
  },
  {
    file: "test/framesExplorerProtocol.test.ts",
    why: "reads the explorer's protocol as text",
    inputs: ["examples/frames-explorer/protocol.ts"],
  },
  {
    file: "test/libraryWidgets.test.ts",
    why: "reads api/surface.txt beside the build it makes",
    inputs: ["api/surface.txt"],
  },
  {
    file: "test/observer.test.ts",
    why: "reads the Viewer's source as text",
    inputs: ["packages/ui/src/Viewer.ts"],
  },
  {
    file: "test/observerCost.test.ts",
    why: "reads the observer cost page as text",
    inputs: ["bench/observerCost.ts"],
  },
  {
    file: "test/packedSet.test.ts",
    why: "names the root's manifest in the sets it packs (a manifest's change runs the full suite)",
    inputs: ["scripts/packSet.mjs"],
  },
  {
    file: "test/usdSubsetComposition.test.ts",
    why: "reads the SimReady samples outside the repository when they're there",
    inputs: [],
  },
  {
    file: "test/astroCurve.test.ts",
    why: "reads its Slang stage as text",
    inputs: [`${SHADERS}/stages/astroCurve.slang`],
  },
  {
    file: "test/boundedLoopsCpu.test.ts",
    why: "reads the CPU references' Slang as text",
    inputs: [`${CORE}/**/*.slang`],
  },
  {
    file: "test/clipEffects.test.ts",
    why: "reads surface.slang as text",
    inputs: [`${SHADERS}/surface.slang`],
  },
  {
    file: "test/composite.test.ts",
    why: "reads 1.x's composite tiles, through a base URL (`new URL(path, data)`) the text doesn't join to a path",
    inputs: ["test/fixtures/1x/Cesium3DTiles/**"],
    hand: true,
  },
  {
    file: "test/contract.test.ts",
    why: "reads the surface shaders and the parity shear kernel as text",
    inputs: [
      `${SHADERS}/surface.slang`,
      `${SHADERS}/surfaceVertex.wgsl`,
      `${SHADERS}/generated/surface.wgsl`,
      "parity/slang/**",
    ],
  },
  {
    file: "test/debugViews.test.ts",
    why: "reads surface.slang as text",
    inputs: [`${SHADERS}/surface.slang`],
  },
  {
    file: "test/designGlobeSiteDrawings.test.ts",
    why: "reads the design globe's drawing modules as text",
    inputs: ["examples/design-globe/*.ts"],
  },
  {
    file: "test/drawPlacement.test.ts",
    why: "reads placement.slang and surface.slang as text",
    inputs: [`${SHADERS}/placement.slang`, `${SHADERS}/surface.slang`],
  },
  {
    file: "test/dynoBin.test.ts",
    why: "reads Dyno's package and the documents that name its command",
    inputs: [
      "tools/dyno/**",
      "AGENTS.md",
      ".claude/skills/dyno/SKILL.md",
      "docs/design/benchmark-devices-and-sharing.md",
      "packages/cesium/README.md",
      "packages/cesium/package.json",
      "bench/dyno.mjs",
      "bench/suite/commands/*.mjs",
    ],
  },
  {
    file: "test/dynoRail.test.ts",
    why: "reads Dyno's routes and design as text",
    inputs: ["bench/suite/routes.tsx", "bench/suite/DESIGN.md"],
  },
  {
    file: "test/dynoSettings.test.ts",
    why: "reads the suite page and the example driver as text",
    inputs: ["bench/suite/suite.ts", "bench/suite/exampleDriver.ts"],
  },
  {
    file: "test/dynoStudies.test.ts",
    why: "checks that its runs leave the repository's studies alone",
    inputs: ["work/studies/**"],
  },
  {
    file: "test/dynoWork.test.ts",
    why: "reads the tracker through hitld",
    inputs: ["work/**", ".human-in-the-lead/**"],
  },
  {
    file: "test/dynoWorkLive.test.ts",
    why: "reads the live tracker through hitld (quarantined)",
    inputs: ["work/**", ".human-in-the-lead/**"],
  },
  {
    file: "test/eye.test.ts",
    why: "reads present.slang as text",
    inputs: [`${SHADERS}/present.slang`],
  },
  {
    file: "test/features.test.ts",
    why: "reads 1.x's tiles, through a base URL (`new URL(path, data)`) the text doesn't join to a path",
    inputs: ["test/fixtures/1x/**"],
    hand: true,
  },
  {
    file: "test/framesExplorerVersion.test.ts",
    why: "reads the umbrella's manifest and the explorer's modules as text",
    inputs: [
      "packages/cesium/package.json",
      "examples/frames-explorer/main.ts",
      "examples/frames-explorer/pageReport.ts",
    ],
  },
  {
    file: "test/geomorph.test.ts",
    why: "reads surface.slang as text",
    inputs: [`${SHADERS}/surface.slang`],
  },
  {
    file: "test/glareSources.test.ts",
    why: "reads glare.slang and the glare's sources as text",
    inputs: [
      `${SHADERS}/glare.slang`,
      `${CORE}/render/post/glare.ts`,
      `${CORE}/scene/lightList.ts`,
    ],
  },
  {
    file: "test/gltfSource.test.ts",
    why: "reads 1.x's glTF samples and its source fixtures",
    inputs: ["test/fixtures/1x/Models/**", "test/fixtures/sources/**"],
  },
  {
    file: "test/heightProfile.test.ts",
    why: "reads placement.slang as text",
    inputs: [`${SHADERS}/placement.slang`],
  },
  {
    file: "test/imageryFade.test.ts",
    why: "reads surface.slang as text",
    inputs: [`${SHADERS}/surface.slang`],
  },
  {
    file: "test/imageryProviderSeam.test.ts",
    why: "reads a tile matrix set fixture",
    inputs: ["test/fixtures/tileMatrixSets/**"],
  },
  {
    file: "test/linker.test.ts",
    why: "reads the Slang and the WGSL it links as text",
    inputs: [
      `${SHADERS}/*.slang`,
      `${SHADERS}/*.wgsl`,
      `${SHADERS}/generated/*.wgsl`,
    ],
  },
  {
    file: "test/lodTransitions.test.ts",
    why: "reads surface.slang and common.slang as text",
    inputs: [`${SHADERS}/surface.slang`, `${SHADERS}/common.slang`],
  },
  {
    file: "test/meterEmission.test.ts",
    why: "reads the meter's Slang and WGSL as text",
    inputs: [
      `${SHADERS}/meter.slang`,
      `${SHADERS}/surface.slang`,
      `${SHADERS}/composite.slang`,
      `${SHADERS}/generated/meter.wgsl`,
    ],
  },
  {
    file: "test/meterGuard.test.ts",
    why: "reads meter.slang as text",
    inputs: [`${SHADERS}/meter.slang`],
  },
  {
    file: "test/observerPanel.test.ts",
    why: "reads the playground's and Dyno's exposure sliders as text",
    inputs: [
      "examples/slang-playground/main.ts",
      "bench/suite/views/Viewer.tsx",
    ],
  },
  {
    file: "test/occlusionCull.test.ts",
    why: "reads cull.slang and the bundles' source as text",
    inputs: [`${SHADERS}/cull.slang`, `${CORE}/render/world/bundles.ts`],
  },
  {
    file: "test/occlusionFeedback.test.ts",
    why: "reads surface.slang and the surface keys' source as text",
    inputs: [`${SHADERS}/surface.slang`, `${CORE}/render/world/surfaceKeys.ts`],
  },
  {
    file: "test/patchLayout.test.ts",
    why: "reads the patch, coverage, dice and surface shaders as text",
    inputs: [
      `${SHADERS}/patch.slang`,
      `${SHADERS}/coverage.slang`,
      `${SHADERS}/dice.slang`,
      `${SHADERS}/surface.slang`,
      `${SHADERS}/surfaceVertex.wgsl`,
    ],
  },
  {
    file: "test/placementJacobian.test.ts",
    why: "reads the surface shaders as text",
    inputs: [`${SHADERS}/surface.slang`, `${SHADERS}/surfaceVertex.wgsl`],
  },
  {
    file: "test/postStageSlang.test.ts",
    why: "reads the post stages' generated WGSL",
    inputs: [`${SHADERS}/generated/**`],
  },
  {
    file: "test/quarantine.test.ts",
    why: "reads AGENTS.md's quarantine list",
    inputs: ["AGENTS.md"],
  },
  {
    file: "test/release.test.ts",
    why: "reads the workspaces' manifests, the Changesets config and the tracker's policy (a manifest's change runs the full suite)",
    inputs: [
      "package.json",
      "packages/*/package.json",
      "apps/*/package.json",
      "tools/*/package.json",
      "cesium-runtime/wasm/package.json",
      ".changeset/config.json",
      ".human-in-the-lead/policy.json",
    ],
  },
  {
    file: "test/shadowCasters.test.ts",
    why: "reads the cull, raycast and surface shaders as text",
    inputs: [
      `${SHADERS}/cull.slang`,
      `${SHADERS}/cullTables.slang`,
      `${SHADERS}/pointCull.slang`,
      `${SHADERS}/raycast.slang`,
      `${SHADERS}/surface.slang`,
      `${SHADERS}/surfaceVertex.wgsl`,
    ],
  },
  {
    file: "test/shadowTuning.test.ts",
    why: "reads surface.slang as text",
    inputs: [`${SHADERS}/surface.slang`],
  },
  {
    file: "test/skyPackBuild.test.ts",
    why: "reads the sky pack's scripts as text",
    inputs: ["scripts/skyPack.mjs", "scripts/skyPack/recipes.mjs"],
  },
  {
    file: "test/starCells.test.ts",
    why: "reads sky.slang as text",
    inputs: [`${CORE}/atmosphere/sky.slang`],
  },
  {
    file: "test/starDraw.test.ts",
    why: "reads sky.slang as text",
    inputs: [`${CORE}/atmosphere/sky.slang`],
  },
  {
    file: "test/stylingRuntime.test.ts",
    why: "reads the runtime's WebAssembly package and core's manifest",
    inputs: [
      "cesium-runtime/wasm/**",
      "packages/core/package.json",
      "test/fixtures/sources/**",
    ],
  },
  {
    file: "test/terrainClip.test.ts",
    why: "reads surface.slang and its WGSL as text",
    inputs: [`${SHADERS}/surface.slang`, `${SHADERS}/generated/surface.wgsl`],
  },
  {
    file: "test/terrainTranslucency.test.ts",
    why: "reads surface.slang, its WGSL and the render context's source as text",
    inputs: [
      `${SHADERS}/surface.slang`,
      `${SHADERS}/generated/surface.wgsl`,
      `${CORE}/scene/RenderContext.ts`,
    ],
  },
  {
    file: "test/tilingScheme.test.ts",
    why: "reads a tile matrix set fixture",
    inputs: ["test/fixtures/tileMatrixSets/**"],
  },
  {
    file: "test/transformsParity.test.ts",
    why: "reads the transforms' generated WGSL and its table",
    inputs: [
      `${SHADERS}/generated/transforms.wgsl`,
      `${SHADERS}/generated/transforms.json`,
    ],
  },
  {
    file: "test/veilWeights.test.ts",
    why: "reads the night sky's sprites shader as text",
    inputs: ["examples/night-sky/sprites.slang"],
  },
  {
    file: "test/workBoardReader.test.ts",
    why: "reads the tracker's ledger through git",
    inputs: ["work/**"],
  },
] satisfies readonly Inputs[];
