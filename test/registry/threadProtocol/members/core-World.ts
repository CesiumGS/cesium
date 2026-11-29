import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    World: {
      snapshot: `
        anchorPlaceRevision anchors arenaBytes batchCount changedViews
        clipsRevision contentRevision curvilinearStats destroyed id
        instanceGeneration items lightCount materialsInUse maxDraws
        maxInstances maxMaterials maxPointSets maxTransforms memory
        pressure raysCast recordCount root slabs tableGeneration
        transformRevision version
      `,
      mutation: `
        submission
      `,
      command: `
        destroy flushUploads freeClip placeAnchor rebaseClock rebind
        removeAnchor removeClip removeDraw removeLight removeMaterial
        removeMesh removeTextureSet removeTransform setCasterMask setClip
        setClipExempt setCollision setColor setCurvilinearAt setDrawDebug
        setDrawShader setDrawTransition setImagery setImageryFade setInstance
        setInstanceStreams setLight setLights setPlaceholder setPlacement
        setPointCuller setPointProperties setSolid setTransform
        setTransformVisible setViewMask setVisible
      `,
      handle: `
        add addAnchor addClip addDraw addLight addMaterial addMesh
        addPointMesh addTransform allocateClip createPlacementParameter
        createPointCuller createTextureSet
      `,
      query: `
        castRays
      `,
      "sync-read": `
        anchorMatrix anchorOf bodyAnchor clipOf drawAnchor
        drawCurvilinearAt drawMatrix drawPlacement feature frameOf hasDraw
        instanceFirst lightAlive localMatrix textureRefs transformAlive
        translucentRange worldMatrix
      `,
      callback: `
        acceleration addFrameCompute addOccluder
      `,
      "cannot-cross": `
        addBrep addPatchMesh addTerrainClipRegion anchorRemovals
        clipBuffer clipSets clippedBundle copyOcclusionCounters ctx
        curvilinearMaps depthBundle drawForRoute drawHasPosition
        drawMaterial drawOverheadBytes draws drawSplats encodeCull encodeRetest
        encodeTranslucent featureIdOf findBodyAnchor forEachLight
        heightBundle identities identity instanceBuffer itemBuffer
        itemIdentity itemOfDraw itemRemoved
        limitNotices markDirty markGpuInstances materialBuffer materialWithFlags mirror
        occluders occlusionLayout pickBundle pickSource placementBuffer
        placementOf positionRefusal prepareFrame prepassBundle raster
        readPatchStats ready recordBuffer releasePlacementParameter
        removeBrep removeTerrainClipRegion retestBundle scene
        setDrawGeometricError setDrawHeightNormal setDrawMaterial
        setGround setImageryArray setPatchDisplay setPatchErrorPixels
        setPickSource setTerrainClip setTerrainClipGround
        setTerrainClipOpacity shaderReady shadowBundle
        tileCurvilinearMap transformBuffer transformsF32Scale twinDraw
        vertexBufferOf
      `,
    },
  },
} satisfies MemberFragment;
