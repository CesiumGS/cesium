import type { MemberFragment } from "../types.ts";

// The data-resource providers' members (CS-808): `read` is a callback the
// engine calls later (CS-1049's rule 7).
export default {
  ".": {
    DataResourceProvider: {
      callback: `
        read
      `,
    },
    FileDataProvider: {
      snapshot: `
        root
      `,
      query: `
        pathOf
      `,
      callback: `
        read
      `,
    },
    HttpDataProvider: {
      snapshot: `
        base
      `,
      "sync-read": `
        urlOf
      `,
      callback: `
        read
      `,
    },
    MemoryDataProvider: {
      callback: `
        read
      `,
      mutation: `
        delete set
      `,
    },
  },
} satisfies MemberFragment;
