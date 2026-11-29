import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    ContentWorld: {
      snapshot: `
        contentRevision pressure version
      `,
      command: `
        freeClip removeDraw removeMesh removeTransform setCollision setColor
        setCurvilinearAt setDrawDebug setDrawTransition setViewMask setVisible
      `,
      handle: `
        addDraw addMesh addTransform allocateClip
      `,
      "sync-read": `
        drawMatrix
      `,
      callback: `
        acceleration
      `,
      "cannot-cross": `
        drawMaterial drawOverheadBytes identity materialWithFlags occluders
        setDrawGeometricError setDrawHeightNormal setDrawMaterial setGround
        setTerrainClip tileCurvilinearMap
      `,
    },
  },
} satisfies MemberFragment;
