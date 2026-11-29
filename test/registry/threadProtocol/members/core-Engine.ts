import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    Engine: {
      snapshot: `
        bulk cameras capabilities clamping environment errors gpuPasses
        gpuSample links occlusionCullStats occlusionStats queries
        renderTargetMemory requests sources stats tilesets time views worlds
      `,
      mutation: `
        aerosol curvilinearBudgetMs icrfToFixed jobBudgetMs
        maximumUploadBytesPerFrame minimumUploadBytesPerFrame moonAxes
        moonPosition occlusionCulling occlusionFeedback renderMode
        sunDirection treeBuildMsPerFrame uploadBytesPerFrame visibility
      `,
      command: `
        destroy removeHeightCapture removeTileset removeView removeWorld
        renderFrame reportError requestRender setStarMap start stop
        trackGpuWork unlink wake
      `,
      handle: `
        addEllipsoid addHeightCapture addView createWorld link uploadModel
      `,
      query: `
        addTerrain addTileset compileShader loadGltf loadModel loadTileset
        open setSkyPack static.create whenReady
      `,
      event: `
        onAfterTick onError
      `,
      "sync-read": `
        clipFilter sampleHeightMostDetailed viewBit
      `,
      callback: `
        onTick
      `,
      dom: `
        setMoonMap
      `,
      "cannot-cross": `
        adoptTileset bodyCamera choice ctx decodeContent device gpu jobs notices
        raster renderers reportFarAnchors scene
      `,
    },
  },
} satisfies MemberFragment;
