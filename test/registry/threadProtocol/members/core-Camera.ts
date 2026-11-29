import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    Camera: {
      snapshot: `
        far givenProjection version
      `,
      mutation: `
        copyFrom direction fov lookAt lookAtInFrame near orient position
        right rotateAroundCenter setIntrinsics setProjection up
      `,
      event: `
        watch
      `,
      "sync-read": `
        fovy frustumPlanes intrinsics projection ray rayDirection record
        viewRotation
      `,
      "cannot-cross": `
        centered copyLens lens pixelAspect shiftX shiftY
      `,
    },
  },
} satisfies MemberFragment;
