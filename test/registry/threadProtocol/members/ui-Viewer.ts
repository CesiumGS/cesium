import type { MemberFragment } from "../types.ts";

export default {
  ui: {
    Viewer: {
      snapshot: `
        clock controls credits engine frames globe orbitDragging
        orbitPivot presentationSuspended skyPackManifest view views
        warnings world
      `,
      mutation: `
        cityLights creditsShown overview policy showGlobe sky split
        sunFromClock
      `,
      command: `
        addAttributions destroy remove setFrameData setSun zoomTo
      `,
      query: `
        addTileset frameData loadModel pick ready setGlobe setSkyPack
        skyPackReady
      `,
      event: `
        events
      `,
      "sync-read": `
        inspectable
      `,
      callback: `
        onOrbitChange onPresentationChange
      `,
      dom: `
        canvas container controller resumePresentation setControls
        static.create suspendPresentation
        suspendPresentationUntil target timeControls
      `,
      "cannot-cross": `
        applyClockSun state
      `,
    },
  },
} satisfies MemberFragment;
