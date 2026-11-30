import type { Listed } from "../../../affected.ts";

export default [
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
] satisfies readonly Listed[];
