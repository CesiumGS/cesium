import type { MemberFragment } from "../types.ts";

// CS-1723's engine member, internal (tagged `@internal`), so `cannot-cross`
// like the other internals (CS-848): a registration whose closure the engine
// calls inside `removeView`, not after the tick, so it is no `event`.
export default {
  ".": {
    Engine: {
      "cannot-cross": `
        onViewRemoved
      `,
    },
  },
} satisfies MemberFragment;
