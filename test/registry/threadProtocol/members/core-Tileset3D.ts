import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    Tileset3D: {
      snapshot: `
        active anchor attributions body casterIdle changedAt createdAt
        credits extensions firstContentAt geometricError idle
        imageryPending isDestroyed isGlobe items lastSelected needsFrames
        pipeline resident retainGeometry root settledAt stats transitioning
        sourceIdentity undrawnReasons url warnings world
      `,
      mutation: `
        debugColorizeTiles debugShowBoundingVolume
        debugShowContentBoundingVolume enableCollision freezeSelection
        imagery lights modelMatrix placement selection show
      `,
      command: `
        destroy setPolicy tilesAdded undrawnTile update
      `,
      query: `
        queryRays static.load
      `,
      event: `
        events onHeightsChanged
      `,
      "sync-read": `
        exactHeight sampleHeight surfaceHeight terrainClipped
        terrainRayTarget tileOfDraw
      `,
      callback: `
        debugTileColor
      `,
      "cannot-cross": `
        addItem bodyless changed dualPosition ellipsoid engine evict
        evictForCapacity imageryReady imageryRefines itemOfDraw
        markCastsOnly moveVolumes movesVertices ownsDraw regionsChanged
        shownViews sourceOfDraw state surfaceChanged updateVolumePad
        useOrigin volumePad
      `,
    },
  },
} satisfies MemberFragment;
