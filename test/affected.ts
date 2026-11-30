// What the affected-tests gate (scripts/affectedTests.mjs, CS-1480,
// CS-1549) adds to `vitest related` for a commit. Vitest follows imports,
// so a test that reads or runs the repository's files from disk instead
// of importing them never shows as related to what it reads. The detector
// below finds those tests in their text, and three lists say what each is:
//
// - SCANS: tests that walk the repository's sources or tree (the seams,
//   the import boundary, the handbook's data, packed checks and the like).
//   The gate runs them on every change, whatever it touches.
// - INPUTS: tests that read named files they don't import (shaders as
//   text, fixtures, api/surface.txt, work items, AGENTS.md), with globs
//   for what the detector can't name. The gate runs one when a changed
//   file matches its inputs, or a path the detector found in it.
// - OWN_FILES: found tests that read only modules they also import, so
//   `vitest related` already covers them.
//
// test/affected.test.ts checks that every test the detector finds is in
// one of the lists; that an OWN_FILES entry is found, with paths the
// detector can name, all of them value imports; and that the lists name
// files and inputs that exist. To grow them: when that test names a file,
// read what the file reads and add it to the list that fits, with the
// reason. Plain data and walks over the files: the gate and its tests
// read it.
import { statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { type ReadFile } from "./projects.ts";

/** A test file listed by hand, from the repository root, with its reason. */
export interface Listed {
  readonly file: string;
  readonly why: string;
  /**
   * Set on a SCANS or INPUTS entry the detector can't find, with `why`
   * saying what it reads and why the text doesn't show it. Without it, an
   * entry the detector doesn't find is stale (`listedProblems`).
   */
  readonly hand?: true;
}

/** A test that reads files it doesn't import: globs from the root. */
export interface Inputs extends Listed {
  readonly inputs: readonly string[];
}

/** Tests that walk the repository's sources or tree: run on every change. */
export const SCANS: readonly Listed[] = [
  {
    file: "test/shareKeys.test.ts",
    why: "walks the packages, examples, lab, spikes and demo for share keys",
  },
  {
    file: "test/apiMoves.test.ts",
    why: "walks the packages and bench for the API review's moves, against api/surface.txt",
  },
  {
    file: "test/attachSky.test.ts",
    why: "walks the import graph from packages/frames/src/resolver.ts, which it doesn't import",
  },
  {
    file: "test/frameCatalog.test.ts",
    why: "walks the frames package's import graph from files it doesn't import",
  },
  {
    file: "test/lazyIr.test.ts",
    why: "walks every umbrella entry's static import graph",
  },
  {
    file: "test/styleNoSlang.test.ts",
    why: "walks the import graphs of core's and ui's entries",
  },
  {
    file: "test/work.test.ts",
    why: "runs hitld work check (a child process of the hitld package, not a path of ours), and the stale-name check over docs, AGENTS.md, packages, handbook, scripts and .claude",
    hand: true,
  },
  {
    file: "test/affected.test.ts",
    why: "checks these lists against every test file",
  },
  {
    file: "test/apiReference.test.ts",
    why: "builds a TypeScript program over the umbrella package and reads api/surface.txt",
  },
  {
    file: "test/bindless.test.ts",
    why: "walks packages/core for bindless bypasses",
  },
  {
    file: "test/boundHeaderCopies.test.ts",
    why: "walks the packages' sources for header copies",
  },
  {
    file: "test/boundedLoops.test.ts",
    why: "walks every Slang file in packages/ and examples/ for unbounded loops",
  },
  {
    file: "test/dataFormats.test.ts",
    why: "walks test/data for each data test's dataset",
  },
  {
    file: "test/deviceFactsSeam.test.ts",
    why: "walks packages/core for device facts read past the seam",
  },
  {
    file: "test/dynoWorkStrings.test.ts",
    why: "walks bench/suite's sources for the Work board's strings",
  },
  {
    file: "test/fetchSeam.test.ts",
    why: "walks every package's sources for fetches past the seam",
  },
  {
    file: "test/framesExplorerRunner.test.ts",
    why: "walks examples/frames-explorer",
  },
  {
    file: "test/glareKernel.test.ts",
    why: "walks packages/core/src for the glare kernel's importers",
  },
  {
    file: "test/gpuDestroySeam.test.ts",
    why: "walks packages/core/src for GPU destroys past the seam",
  },
  {
    file: "test/handbookData.test.ts",
    why: "reads the handbook's sources and snippets and builds a program over them",
  },
  {
    file: "test/publishedTypes.test.ts",
    why: "emits the declarations of every package from their sources and compiles consumer probes over them",
  },
  {
    file: "test/importBoundary.test.ts",
    why: "walks every package's imports against its manifest",
  },
  {
    file: "test/importCycles.test.ts",
    why: "walks every package's sources for import cycles",
  },
  {
    file: "test/internalMembers.test.ts",
    why: "builds a TypeScript program over the packages' declarations",
  },
  {
    file: "test/ionToken.test.ts",
    why: "walks the packages' and bench's sources for a written ion token",
  },
  { file: "test/ir.test.ts", why: "lists packages/core/src/ir" },
  {
    file: "test/irJson.test.ts",
    why: "walks packages/core/src/ir and test/fixtures/irJson",
  },
  {
    file: "test/layerKnowledge.test.ts",
    why: "walks packages/core/src's folders for what each layer knows",
  },
  {
    file: "test/noSceneGains.test.ts",
    why: "walks packages/core's Slang and TypeScript for scene gains",
  },
  {
    file: "test/observerDocs.test.ts",
    why: "walks the handbook and reads the umbrella's README and api/surface.txt",
  },
  {
    file: "test/packedChecks.test.ts",
    why: "walks every package's sources and manifests",
  },
  {
    file: "test/pinned1x.test.ts",
    why: "walks 2.0's folders for imports of the pinned 1.x",
  },
  {
    file: "test/precision.test.ts",
    why: "walks every package's sources for precision bypasses",
  },
  {
    file: "test/projectiveCamera.test.ts",
    why: "walks every package's sources for projection matrices built past the camera",
  },
  {
    file: "test/projects.test.ts",
    why: "walks test/ for each file's Vitest project",
  },
  {
    file: "test/renderFeatureSeams.test.ts",
    why: "builds a TypeScript program over the render features",
  },
  {
    file: "test/repoPaths.test.ts",
    why: "walks scripts/ for paths into the old layout",
  },
  {
    file: "test/runtimeWorkspace.test.ts",
    why: "walks cesium-runtime and the packages for imports of it",
  },
  {
    file: "test/seams.test.ts",
    why: "walks packages/ and examples/ for bypasses of every seam",
  },
  {
    file: "test/skyPackGuard.test.ts",
    why: "lists the tracked files for sky packs",
  },
  {
    file: "test/surfaceMap.test.ts",
    why: "builds a TypeScript program over the packages against api/surface.txt",
  },
  {
    file: "test/threadProtocol.test.ts",
    why: "checks the thread protocol against api/surface.txt and the packages' surface",
  },
  {
    file: "test/webgpuGlobals.test.ts",
    why: "walks every package's sources for WebGPU globals",
  },
];

const CORE = "packages/core/src";
const SHADERS = `${CORE}/shaders`;

/** Tests that read named files they don't import: run when one changes. */
export const INPUTS: readonly Inputs[] = [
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
    why: "reads the registries' own folders, to check the fragments' imports and to copy them into the throwaway repository where two branches merge",
    inputs: [
      "test/registry/**",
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
];

/** Tests the detector finds that `vitest related` already covers. */
export const OWN_FILES: readonly Listed[] = [
  {
    file: "test/dynoRunLock.test.ts",
    why: "reads only the lock files it makes",
  },
  {
    file: "test/dynoRuns.test.ts",
    why: "reads only the results folders it makes",
  },
  { file: "test/frameJumps.test.ts", why: "reads only the folders it makes" },
];

/** A directory walk, or a program over many files. */
const WALKS =
  /\b(?:readdirSync|readdir|opendirSync|globSync|glob)\s*\(|\bcreateProgram\s*\(|["']ls-files["']/;
/** A read of a file, or a process started on one. */
const READS =
  /\b(?:readFileSync|readFile|existsSync|statSync|lstatSync|createReadStream|readdirSync|readdir|globSync|execFileSync|execFile|execSync|spawnSync|spawn|fork)\s*\(/;
/** The repository's root, named in a module. */
const ROOT_REFERENCE =
  /new URL\(\s*["'`]\.\.?\/?["'`]\s*,\s*import\.meta\.url|import\.meta\.dirname|process\.cwd\(\)|\brepo\b|["'`]rev-parse["'`]/;

/** Imports of every kind, with their specifiers. */
const ANY_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']|\bvi\.(?:mock|doMock|importActual)\(\s*["']([^"']+)["']/g;
/** Value imports (not `import type`), static, bare or dynamic. */
const VALUE_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']/g;
/**
 * A string that names a path into the repository: relative to the module
 * (`./`, `../`), or from the root by a top-level folder or file. A
 * template's static start counts, up to its first `${`.
 */
const PATH_LITERAL =
  /["'`]((?:\.{1,2}\/)+[^"'`$\s]*|(?:packages|examples|handbook|work|api|bench|scripts|docs|test|tools|cesium-runtime|parity|spikes|apps|lab|demo|standalone|\.changeset|\.human-in-the-lead|\.claude)\/[^"'`$\s]*|AGENTS\.md|README\.md|package\.json|pnpm-lock\.yaml|vite\.config\.ts)(?=["'`$])/g;

/** What a path from the root is in the repository, if anything. */
export type PathKind = (path: string) => "file" | "dir" | undefined;

/** A PathKind over the files under `root`. */
export function kindUnder(root: string): PathKind {
  return (path) => {
    try {
      return statSync(join(root, path)).isDirectory() ? "dir" : "file";
    } catch {
      return undefined;
    }
  };
}

/** How a test reads the repository from disk, found in its text. */
export interface Reads {
  /** `walks` when a module walks a folder of the repository. */
  readonly kind: "walks" | "reads";
  /** The test file itself, or the test/ helper that reads or walks. */
  readonly via: string;
  /** The repository's files and folders its modules name, from the root. */
  readonly paths: readonly string[];
  /** The modules its closure imports for their values, from the root. */
  readonly imports: readonly string[];
}

/** `specifier` from `file`, from the root, or undefined outside it. */
function resolved(file: string, specifier: string): string | undefined {
  const path = specifier.replace(/[?#].*$/, "");
  const to = path.startsWith(".")
    ? normalize(join(dirname(file), path))
    : normalize(path);
  const clean = to.replaceAll("\\", "/").replace(/\/+$/, "");
  return clean === "." || clean.startsWith("..") || clean === ""
    ? undefined
    : clean;
}

/**
 * The test files that read or run the repository's files from disk. A
 * module of a test's closure through test/ that reads, walks or starts a
 * process, and names a path of the repository or its root, makes the test
 * a candidate; `paths` lists every repository path its modules name
 * outside their imports. A heuristic over the text: it finds candidates,
 * and the lists say what each is.
 */
export function readsRepository(
  files: readonly string[],
  read: ReadFile,
  kindOf: PathKind,
): Map<string, Reads> {
  const own = new Map<
    string,
    {
      reads: boolean;
      walks: boolean;
      paths: string[];
      imports: string[];
      helpers: string[];
    }
  >();
  const moduleOf = (file: string) => {
    let known = own.get(file);
    if (!known) {
      const text = read(file) ?? "";
      const imports = [...text.matchAll(VALUE_IMPORT)]
        .map((m) => resolved(file, (m[1] ?? m[2] ?? m[3])!))
        .filter((p): p is string => p !== undefined);
      const body = text.replace(ANY_IMPORT, "");
      const paths = [
        ...new Set(
          [...body.matchAll(PATH_LITERAL)]
            .map((m) => resolved(file, m[1]!))
            .filter((p): p is string => p !== undefined && !!kindOf(p)),
        ),
      ];
      const repository = paths.length > 0 || ROOT_REFERENCE.test(body);
      known = {
        reads: repository && READS.test(body),
        walks: repository && WALKS.test(body),
        paths,
        imports,
        helpers: imports.filter(
          (p) => p.startsWith("test/") && /\.m?[jt]s$/.test(p),
        ),
      };
      own.set(file, known);
    }
    return known;
  };
  const out = new Map<string, Reads>();
  for (const file of files) {
    const seen = new Set([file]);
    const queue = [file];
    let walker: string | undefined;
    let reader: string | undefined;
    const paths = new Set<string>();
    const imports = new Set<string>();
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!;
      const module = moduleOf(at);
      module.imports.forEach((p) => imports.add(p));
      if (module.reads || module.walks) {
        module.paths.forEach((p) => paths.add(p));
        reader ??= at;
        if (module.walks) {
          walker ??= at;
        }
      }
      for (const to of module.helpers) {
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
    if (reader) {
      out.set(file, {
        kind: walker ? "walks" : "reads",
        via: walker ?? reader,
        paths: [...paths].sort(),
        imports: [...imports].sort(),
      });
    }
  }
  return out;
}

/**
 * The OWN_FILES entries that can't stand. An entry stands only when the
 * detector finds its test, finds the paths it reads, and every one of them
 * is one of its value imports (no folder walked). One the detector doesn't
 * find is stale; one whose paths it can't read (built with `join`, say)
 * belongs in SCANS or INPUTS, where the gate runs it.
 */
export function ownFilesProblems(
  found: ReadonlyMap<string, Reads>,
  own: readonly Listed[],
  kindOf: PathKind,
): string[] {
  return own.flatMap(({ file }) => {
    const reads = found.get(file);
    if (!reads) {
      return [`${file} isn't found by the detector: the entry is stale`];
    }
    if (reads.paths.length === 0) {
      return [
        `${file} reads paths the detector can't name: list it in SCANS or INPUTS`,
      ];
    }
    const imported = new Set(reads.imports);
    const extra = reads.paths.filter(
      (p) => kindOf(p) === "dir" || !imported.has(p),
    );
    return extra.length
      ? [`${file} reads ${extra.join(", ")}, which it doesn't import`]
      : [];
  });
}

/**
 * The SCANS and INPUTS entries that are stale: the detector doesn't find
 * the test, and the entry isn't marked `hand`. A hand entry the detector
 * does find is also refused: the mark is stale, the detector reads it now.
 */
export function listedProblems(
  found: ReadonlyMap<string, Reads>,
  listed: readonly Listed[],
): string[] {
  return listed.flatMap(({ file, hand }) => {
    if (!found.has(file) && !hand) {
      return [
        `${file} isn't found by the detector: the entry is stale, or mark it hand`,
      ];
    }
    return found.has(file) && hand
      ? [`${file} is found by the detector: drop its hand mark`]
      : [];
  });
}

/**
 * Inputs the detector finds for the gate, beside INPUTS: each found
 * test's repository paths, a folder as `folder/**`. A top-level folder
 * alone is a scan's, and left out.
 */
export function foundInputs(
  found: ReadonlyMap<string, Reads>,
  kindOf: PathKind,
): Inputs[] {
  return [...found].flatMap(([file, reads]) => {
    const inputs = reads.paths.flatMap((p) =>
      kindOf(p) !== "dir" ? [p] : p.includes("/") ? [`${p}/**`] : [],
    );
    return inputs.length
      ? [{ file, why: "names a file it reads or runs", inputs }]
      : [];
  });
}
