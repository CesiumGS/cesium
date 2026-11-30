import type { NameFragment } from "../types.ts";

// The request path's exports (CS-1626): the hook's types and the
// scope-bound fetch a provider's `fetchTile` and a source get.
export default {
  ".": {
    type: `
      AuthAnswer AuthFailure ScopedFetch
    `,
  },
} satisfies NameFragment;
