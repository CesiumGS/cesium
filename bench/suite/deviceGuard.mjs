// The handbook's guard against device data (CS-738; docs/design/benchmark-devices-and-sharing.md,
// section 5, "Privacy"). The handbook is for outside readers: it holds the
// alias and the class of a device where it says anything, and never a
// device ID, a hardware object or a configuration. `findDeviceData` reads the
// page the handbook build is about to write and names what it must not
// hold. Each reason says where the value came from, never the value.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DEVICE_ID, deviceDirectory, readDevice } from "./devices.mjs";
import { unionFiles } from "./storage/runs.mjs";

/** A device record's identity fields, as a JSON key. */
const KEYS = [
  ["hardwareKey", "a hardware key"],
  ["hardwareChanged", "a hardware change"],
  ["enrolledKey", "an enrolled hardware key"],
  ["configKey", "a configuration key"],
  ["seriesKey", "a configuration series key"],
];

/** A configuration's own fields: settings and flags that say how a machine is set up. */
const CONFIGURATION_KEYS = ["browserArgs", "uncappedArgs", "powerPlan"];

/** What the guard knows to look for in this machine's files, and nothing it prints. */
export function localDeviceValues({
  env = process.env,
  limit = 20000,
} = {}) {
  const values = new Map();
  const add = (value, what) => {
    if (typeof value === "string" && value.length >= 16) {
      values.set(value, what);
    }
  };
  try {
    const device = readDevice(deviceDirectory(env), env);
    add(device?.id, "this device's ID");
    add(device?.hardwareKey, "this device's hardware key");
  } catch {
    // An unreadable device file is its own error elsewhere.
  }
  const results =
    env.BENCH_RESULTS ??
    join(env.HOME ?? env.USERPROFILE ?? homedir(), ".cesium-bench", "results");
  if (existsSync(results)) {
    let seen = 0;
    for (const [, path] of unionFiles(results, {
      filter: (n) => n.endsWith(".summary.json"),
    })) {
      if (++seen > limit) {
        break;
      }
      try {
        const s = JSON.parse(readFileSync(path, "utf8"));
        add(s.device?.id, "a device ID from the results");
        add(s.device?.hardwareKey, "a hardware key from the results");
        add(s.configKey, "a configuration key from the results");
        add(s.seriesKey, "a configuration series key from the results");
      } catch {
        // A damaged summary says nothing.
      }
    }
  }
  return values;
}

/**
 * What a page holds that the handbook must not: a device ID, a hardware
 * object, a configuration, or a value this machine's files hold for one.
 * `values` is `localDeviceValues()`: a Map of value → what it is.
 */
export function findDeviceData(html, { values = new Map() } = {}) {
  const found = new Set();
  for (const [key, what] of KEYS) {
    if (new RegExp(`["']${key}["']\\s*:`).test(html)) {
      found.add(`${what} (a "${key}" field)`);
    }
    if (new RegExp(`\\b${key}\\s*:\\s*["'][0-9a-f]{16}["']`).test(html)) {
      found.add(`${what} (a "${key}" field)`);
    }
  }
  if (/["']id["']\s*:\s*["'][a-z2-7]{26}["']/.test(html)) {
    found.add("a device ID (an id of 26 base32 characters)");
  }
  if (
    /["']gpus["']\s*:\s*\[/.test(html) &&
    /["'](?:memoryGiB|architecture|cores)["']\s*:/.test(html)
  ) {
    found.add("a hardware object (gpus, memory or cores)");
  }
  for (const key of CONFIGURATION_KEYS) {
    if (new RegExp(`["']${key}["']\\s*:`).test(html)) {
      found.add(`a configuration (a "${key}" field)`);
    }
  }
  for (const [value, what] of values) {
    if (html.includes(value)) {
      found.add(what);
    }
  }
  return [...found];
}

export { DEVICE_ID };
