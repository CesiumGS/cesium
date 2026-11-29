// The quiet bars a measurement ran under, and the words for a busy machine
// (CS-1410). The quiet rule (status.mjs, CS-1179) holds a queued measurement
// until the machine is under four bars, each with a default and a setting
// that moves it (DYNO_QUIET_FOREGROUND, DYNO_QUIET_BACKGROUND,
// DYNO_QUIET_GPU, DYNO_QUIET_LOAD). A measurement that runs with any bar
// above its default (the owner's choice for cold starts, CS-1408) says so
// in its verdict: "measured on a busy machine", with the bars.
import process from "node:process";
import { quietBarSettings } from "./commands/status.mjs";

const LABELS = {
  foreground: ["foreground CPU", " per core"],
  background: ["background CPU", " per core"],
  gpu: ["GPU busy share", "%"],
  load: ["load", " per core"],
};

/**
 * The bars in force, from the environment the measurement inherits: for
 * each bar its value (null: off), default, where it came from ("default"
 * or the setting's name), and whether it is above its default (`loosened`;
 * a bar that is off is above any default).
 */
export function quietBarRecord(env = process.env) {
  const record = {};
  for (const [name, s] of Object.entries(quietBarSettings(env))) {
    record[name] = {
      value: s.value,
      default: s.default,
      source: s.source,
      loosened: s.value === null || s.value > s.default,
    };
  }
  return record;
}

/** Whether any bar is above its default. */
export const isBusyMachine = (bars) =>
  Boolean(bars) && Object.values(bars).some((b) => b.loosened);

const show = (name, bar) => {
  const [label, unit] = LABELS[name] ?? [name, ""];
  const value = bar.value === null ? "off" : `${bar.value}${unit}`;
  return `${label} ${value} (default ${bar.default}${unit}, ${bar.source})`;
};

/**
 * The verdict's words: "measured on a busy machine" and the bars that were
 * loosened, each with its default and where it came from. Undefined when
 * every bar is at or under its default (or the run recorded none).
 */
export function busyMachineText(bars) {
  if (!isBusyMachine(bars)) {
    return undefined;
  }
  const loosened = Object.entries(bars)
    .filter(([, b]) => b.loosened)
    .map(([name, b]) => show(name, b));
  return `measured on a busy machine: quiet bars loosened (${loosened.join("; ")})`;
}

/**
 * The fields a run's result records (spread into the results object):
 * every bar with its source, and the words when any is loosened.
 */
export function busyMachineFields(env = process.env) {
  const quietBars = quietBarRecord(env);
  const text = busyMachineText(quietBars);
  return { quietBars, ...(text ? { busyMachine: text } : {}) };
}
