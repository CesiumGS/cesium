import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    Tile: {
      snapshot: `
        appliedCasterMask appliedMask appliedPlaceholderMask arrivedAt base
        bytes casterMask castsOnly childrenPartition childrenWithinParent clip
        contentAvailable contentOrigin contentResource contentUrl contentVolume copyright
        debugColor debugWord depth drawnOnce empty external fetchStartAt
        fillFromParent geometricError geometry hasContent headerKey
        lastBytes noFitAt ownContentVolume ownVolume
        placeholderMask purpose refine renderable requestPriority
        requestVolume residentBelow standInMask state summary touchSeq
        touchedFrame transform transitionStart viewMask viewedAt volume
        wantedAt
      `,
      "sync-read": `
        viewState
      `,
      "cannot-cross": `
        appliedHoles children drawnCache drawnOthers globe holes items
        occludee parent placement tileset touchNext touchPrev views
      `,
    },
  },
} satisfies MemberFragment;
