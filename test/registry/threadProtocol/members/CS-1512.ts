import type { MemberFragment } from "../types.ts";

// CS-1512: the sample buffer is counted in bytes.
export default {
  ".": {
    SourceRuntime: {
      snapshot: `
        bufferedSampleBytes
      `,
    },
  },
} satisfies MemberFragment;
