import type { NameFragment } from "../types.ts";

export default {
  time: {
    local: `
      Clock Instant Interval IntervalSet LeapSeconds MOON_RADIUS greenwichSiderealTime
      ianaAbbreviation ianaOffsetMinutes icrfToFixed julianDate moonAxes
      moonPosition placeZone sunDirection sunElevation sunPosition sunTimes
      tdbMinusTt timeParts
    `,
  },
} satisfies NameFragment;
