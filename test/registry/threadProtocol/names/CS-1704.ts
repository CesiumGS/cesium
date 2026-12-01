import type { NameFragment } from "../types.ts";

// The Viewer's content warning says why (CS-1704): the reason's type and the
// role's, which `ViewerWarning` now carries.
export default {
  ui: {
    type: `
      ContentFailureReason ContentRole
    `,
  },
} satisfies NameFragment;
