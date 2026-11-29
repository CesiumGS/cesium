import type { NameFragment } from "../types.ts";

export default {
  frames: {
    local: `
      EarthOrientationParameters Ephemeris FRAME_DATA_ROLES Frame
      MOON_ME_ORIENTATION_RADIANS PiecewiseFrame PiecewiseJumpError
      CurvilinearFrame SwitchFrame Trajectory TwoVectorDegenerateError
      TwoVectorFrame accuracySpan angularVelocity axesAt
      celestialToTerrestrial convertPoint createFrameCatalog createFrames
      createFramesPickInterpreter createSkyState dominantTerm drawnThrough
      earthOrientationSigma eastNorthUpFrame frameBias framePoint
      frameTransform frameVelocity isCurvilinearFrame isSwitchFrame loadFrameData
      loadFrameRoles parseOem pickIn piecewiseFrame pointAccuracy readSpk
      rigPreset rotationPart routeForward routeInverse routeLegs routeRevision
      samplePath separationAccuracy skyState curvilinearEdgeOf curvilinearFrame
      switchFrame toParentMatrix truePick twoVectorFrame curvilinearForward
      curvilinearInverse
    `,
  },
} satisfies NameFragment;
