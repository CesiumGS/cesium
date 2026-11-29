import type { NameFragment } from "../types.ts";

export default {
  measure: {
    type: `
      AccuracyStatement AccuracyTerm AlignmentMeasurement CurveOptions
      DesignMeasurement DrawnAnchor DrawnDistance DrawnDistanceOptions
      DrawnSamples DrawnView Leg MeasureOptions MeasurePoint Measurement
      ScreenScale ShapiroBody SurfaceDistance TerrainLineOfSight
      TerrainLineOfSightOptions WarningCode
    `,
  },
} satisfies NameFragment;
