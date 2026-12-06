import type { NameFragment } from "../types.ts";

// The orthographic camera (CS-218): the orthographic projection by its
// height is plain data and a pure constructor. fitBounds and the dolly
// between projections aren't core's: CS-1124 publishes them in
// @cesium/navigation.
export default {
  ".": {
    type: `
      CameraOrthographic
    `,
    local: `
      projectionFromOrthographicHeight
    `,
  },
} satisfies NameFragment;
