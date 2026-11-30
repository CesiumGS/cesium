import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    Globe: {
      snapshot: `
        active anchor attributions body casterIdle changedAt createdAt
        credits extensions firstContentAt geometricError idle
        imageryPending isDestroyed isGlobe items lastSelected needsFrames
        pipeline resident retainGeometry root settledAt stats terrain
        transitioning sourceIdentity undrawnReasons url warnings world
      `,
      mutation: `
        debugColorizeTiles debugShowBoundingVolume
        debugShowContentBoundingVolume enableCollision frame
        freezeSelection imagery lights modelMatrix placement selection
        shader show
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
        exactHeight sampleHeight stoppingTerrainHit surfaceHeight
        terrainClipped terrainRayTarget tileOfDraw
      `,
      callback: `
        debugTileColor
      `,
      "cannot-cross": `
        addItem bodyless changed clips dualPosition ellipsoid engine evict
        evictForCapacity imageryReady imageryRefines itemOfDraw
        markCastsOnly moveVolumes movesVertices ownsDraw regionsChanged
        shownViews sourceOfDraw state static.create surfaceChanged touched
        updateVolumePad useOrigin volumePad
      `,
    },
  },
} satisfies MemberFragment;
