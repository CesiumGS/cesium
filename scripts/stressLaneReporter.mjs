// The stress lane's own Vitest reporter (scripts/stressLane.mjs): it writes
// what the JSON report leaves out, the run's unhandled errors and why it
// ended, to the file STRESS_LANE_RUN names, so a crash outside any file
// can't hide behind a failure in the quarantine.
import { writeFileSync } from "node:fs";

export default class StressLaneReporter {
  onTestRunEnd(...[, unhandledErrors, reason]) {
    const file = process.env.STRESS_LANE_RUN;
    if (!file) {
      return;
    }
    writeFileSync(
      file,
      JSON.stringify({
        reason: reason ?? "unknown",
        unhandled: (unhandledErrors ?? []).map((e) =>
          String(e?.message ?? e?.name ?? e).split("\n")[0],
        ),
      }),
    );
  }
}
