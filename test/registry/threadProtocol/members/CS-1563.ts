import type { MemberFragment } from "../types.ts";

// A placed model's parts and animations (CS-1563). Their constructors are
// private, made by the engine's `static make`; `@internal` members are the
// engine's own.
export default {
  ".": {
    Engine: {
      "cannot-cross": `
        modelAnimation
      `,
    },
    ModelPlacement: {
      snapshot: `
        animations parts
      `,
      handle: `
        part
      `,
    },
    ModelPart: {
      snapshot: `
        localMatrix modelMatrix name path
      `,
      mutation: `
        matrix opacity show tint
      `,
      "cannot-cross": `
        index static.make
      `,
    },
    ModelAnimation: {
      snapshot: `
        duration index name playing
      `,
      mutation: `
        loop rate timeOffset
      `,
      command: `
        pause play stop
      `,
      "cannot-cross": `
        active advance channels static.make timeAt
      `,
    },
  },
} satisfies MemberFragment;
