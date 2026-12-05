import type { NameFragment } from "../types.ts";

// A placed model's parts and animations (CS-1563): handles the engine makes,
// whose setters write its world.
export default {
  ".": {
    engine: `
      ModelAnimation ModelPart
    `,
  },
} satisfies NameFragment;
