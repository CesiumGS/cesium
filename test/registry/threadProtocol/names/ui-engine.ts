import type { NameFragment } from "../types.ts";

export default {
  ui: {
    engine: `
      Viewer attachCredits attachInspector attachObserverPanel
      attachTimeControls engineSnapshot followZoom inspectEngine orbitState
    `,
  },
} satisfies NameFragment;
