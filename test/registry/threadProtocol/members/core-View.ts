import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    View: {
      snapshot: `
        anchorRevision aspect body bodyAnchor capFaces capNote clipSets
        debugLegend effective observerRevision pixelRect readout support
      `,
      mutation: `
        aerialPerspective ambientOcclusion ambientOcclusionRadius
        background camera cityLights clearColor clipCaps clipMask debug
        enabled fxaa lighting lodExponent lodTransitions observer
        occlusionCulling occlusionFeedback occlusionState outputEncoding
        overlays shadows sunDisk translucencyMethod viewport world
      `,
      command: `
        setAnchorPlacement setCameraFromAnchor setClips setParameter
      `,
      query: `
        pick pickPoint pickPosition readHdr
      `,
      "sync-read": `
        anchorCamera anchorPlacement anchorRoute contains explain
        parameterValue toPixel
      `,
      callback: `
        renderRoot
      `,
      dom: `
        target
      `,
      "cannot-cross": `
        anchorRoutes anchorState autoExposure clipMaskRevision debugMode
        exposureScale glareResolved hasParameterValue parameterRevision
        pendingGlareReads pendingHdrReads pendingPicks pickPlacements profile
        profileContext releaseParameters releaseStages setAnchorRoute
        stagesRevision wake
      `,
    },
  },
} satisfies MemberFragment;
