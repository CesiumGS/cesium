import type { MemberFragment } from "../types.ts";

export default {
  ".": {
    GlobeController: {
      snapshot: `
        inputs moving target view
      `,
      mutation: `
        enabled heading inertiaSpin maximumHeight minimumHeight pitch
        range wheelZoomRate zoomKick zoomResponse
      `,
      command: `
        focus stop
      `,
      callback: `
        surfaceHeight update
      `,
      dom: `
        dispose element ignore
      `,
    },
  },
} satisfies MemberFragment;
