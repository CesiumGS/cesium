import type { NameFragment } from "../types.ts";

export default {
  time: {
    type: `
      ClockMode IntervalIntersectionOptions IntervalMergeOptions
      IntervalOptions IntervalSetOptions SunTimes TimeParts TimeZone ZoneLookup
    `,
  },
} satisfies NameFragment;
