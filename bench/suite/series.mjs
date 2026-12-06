// Series, devices and facets (CS-738; docs/design/benchmark-devices-and-sharing.md,
// sections 1 and 3), shared by the CLI, Dyno's views and the tests. It reads
// run summaries only, and no Node module, so a page can import it.
//
// The rule it carries: a series is one device and one configuration family
// (`device.id`, `seriesKey`). Two devices never share a series, a pair or an
// average. A run from before devices has no device, so it reads under its
// machine alias, else its GPU, and its series has no family.

/** What a summary says about its device (no hardware key, no fingerprint). */
export function deviceOf(summary) {
  const alias = summary.device?.alias ?? summary.machine;
  return {
    ...(summary.device?.id ? { id: summary.device.id } : {}),
    ...(alias ? { alias } : {}),
    ...(summary.device?.class ? { class: summary.device.class } : {}),
    ...(typeof summary.hardware === "string"
      ? { hardware: summary.hardware }
      : {}),
  };
}

/**
 * Whether two runs are from one device, by what they record: { same, by,
 * reason }. Device IDs decide when both runs have one; otherwise the alias,
 * class and hardware must agree (`by: "alias"`: it can't tell two identical
 * machines apart). A run that names no device can't be placed. The command
 * line uses this; a page places a run with `deviceKeys`.
 */
export function sameDevice(a, b) {
  const da = deviceOf(a);
  const db = deviceOf(b);
  if (da.id && db.id) {
    return da.id === db.id
      ? { same: true, by: "id" }
      : {
          same: false,
          by: "id",
          reason: "the two runs have different device IDs",
        };
  }
  if (!da.alias || !db.alias) {
    return {
      same: false,
      by: "none",
      reason: `${!da.alias ? "the first" : "the second"} run records no device, so it can't be placed`,
    };
  }
  for (const field of ["alias", "class", "hardware"]) {
    if (da[field] !== undefined && db[field] !== undefined) {
      if (da[field] !== db[field]) {
        return {
          same: false,
          by: "alias",
          reason: `the two runs differ in the device's ${field}`,
        };
      }
    }
  }
  return { same: true, by: "alias" };
}

/** What a device is called in words: its alias, else its GPU. */
export const deviceName = (summary) =>
  summary.device?.alias ?? summary.machine ?? summary.hardware ?? "unknown";

/**
 * Each run's device key, by run. A device is its ID; a run without one reads
 * under its alias (the ID of the one device that holds the alias, when the
 * runs say so: the runs from before enrollment), else under its GPU. The same
 * key means the same device within these runs.
 */
export function deviceKeys(summaries) {
  const ids = new Map();
  const clash = new Set();
  for (const s of summaries) {
    const alias = s.device?.alias ?? s.machine;
    const id = s.device?.id;
    if (alias && id) {
      if (ids.has(alias) && ids.get(alias) !== id) {
        clash.add(alias);
      }
      ids.set(alias, id);
    }
  }
  const keys = new Map();
  for (const s of summaries) {
    const alias = s.device?.alias ?? s.machine;
    const id = s.device?.id ?? (alias && !clash.has(alias) && ids.get(alias));
    keys.set(
      s,
      id ? `id:${id}` : alias ? `alias:${alias}` : `hardware:${s.hardware ?? "?"}`,
    );
  }
  return keys;
}

/**
 * Whether a timing comparison of two runs must be refused: they are from
 * different devices (by `deviceKeys`). { refused, devices } names both
 * devices, so a view can say which and offer each device's own comparison.
 */
export function crossDevice(a, b, keys) {
  return {
    refused: keys.get(a) !== keys.get(b),
    devices: [deviceName(a), deviceName(b)],
  };
}

/** The part of a run's identity a Trends series follows besides the device. */
export const familyOf = (summary) => summary.seriesKey ?? "-";

/** The configuration fields facets and family labels read, in this order. */
export const CONFIGURATION_FIELDS = [
  ["os", "OS"],
  ["browser", "Browser"],
  ["browserMode", "Browser mode"],
  ["powerPlan", "Power plan"],
  ["flags", "Flags"],
];

/** "darwin 25 arm64" or a long OS text, as its family: "darwin", "windows", "linux". */
export function osFamily(text) {
  if (typeof text !== "string") {
    return undefined;
  }
  const word = /\((darwin|win32|linux)\b/i.exec(text)?.[1] ?? /[a-z]+/i.exec(text)?.[0];
  const family = word?.toLowerCase();
  return family === "win32" ? "windows" : family;
}

/** A browser as its name, without versions ("Microsoft Edge 155.0.1" → "Microsoft Edge"). */
export function browserName(text) {
  if (typeof text !== "string") {
    return undefined;
  }
  return (
    text
      .replace(/\bv?\d+(?:[.\-_]\d+)*\b/g, " ")
      .replace(/\s+/g, " ")
      .trim() || undefined
  );
}

/**
 * A run's value of one configuration facet, as words (undefined: not
 * recorded). The OS and the browser read as their family and name, so a
 * version change doesn't split a facet.
 */
export function configurationValue(summary, field) {
  const c = summary.configuration;
  if (!c) {
    return undefined;
  }
  if (field === "os") {
    return osFamily(c.os);
  }
  if (field === "browser") {
    return browserName(c.browser);
  }
  if (field === "flags") {
    const flags = [...(c.browserArgs ?? [])].sort();
    return flags.length ? flags.join(" ") : "default flags";
  }
  const value = c[field];
  return typeof value === "string" && value ? value : undefined;
}

// ------------------------------------------------------------------ facets

/** A facet with nothing picked. */
export const ALL = "*";

/** The facets' default: every device, class and configuration. */
export const NO_FACETS = {
  device: ALL,
  hardwareClass: ALL,
  os: ALL,
  browser: ALL,
  browserMode: ALL,
  powerPlan: ALL,
  flags: ALL,
};

/**
 * Whether a run passes the facets: `keys` is `deviceKeys` of the runs, and a
 * facet at "*" passes every run. A run that didn't record a configuration
 * field passes only that facet's "*".
 */
export function passesFacets(summary, facets, keys) {
  const f = { ...NO_FACETS, ...facets };
  if (f.device !== ALL && keys.get(summary) !== f.device) {
    return false;
  }
  if (f.hardwareClass !== ALL && summary.device?.class !== f.hardwareClass) {
    return false;
  }
  for (const [field] of CONFIGURATION_FIELDS) {
    if (f[field] !== ALL && configurationValue(summary, field) !== f[field]) {
      return false;
    }
  }
  return true;
}

/** How many facets are not at "*". */
export const activeFacets = (facets) =>
  Object.entries({ ...NO_FACETS, ...facets }).filter(
    ([key, value]) => key in NO_FACETS && value !== ALL,
  ).length;

/**
 * What each facet can pick over these runs: { device: [[value, label]],
 * hardwareClass: [...], os: [...], … }, most runs first. A facet with one
 * value is still listed, so a view can say what it is.
 */
export function facetOptions(summaries, keys = deviceKeys(summaries)) {
  const count = (pick, label) => {
    const found = new Map();
    for (const s of summaries) {
      const value = pick(s);
      if (value === undefined) {
        continue;
      }
      const entry = found.get(value) ?? { label: label({ s, value }), runs: 0 };
      entry.runs++;
      found.set(value, entry);
    }
    return [...found]
      .sort((a, b) => b[1].runs - a[1].runs || a[0].localeCompare(b[0]))
      .map(([value, { label }]) => [value, label]);
  };
  return {
    device: count(
      (s) => keys.get(s),
      ({ s }) => deviceName(s),
    ),
    hardwareClass: count(
      (s) => s.device?.class,
      ({ value }) => value,
    ),
    ...Object.fromEntries(
      CONFIGURATION_FIELDS.map(([field]) => [
        field,
        count(
          (s) => configurationValue(s, field),
          ({ value }) => value,
        ),
      ]),
    ),
  };
}

// ------------------------------------------------------------------ health

/**
 * The timing health bar: the state before the run, never the state during
 * it (the design's section 6: what happens during a run is partly caused by
 * the change under test). A run fails it on battery, with a thermal state
 * other than nominal, or measured on a busy machine. `unknown` lists what a
 * run didn't record: a run that fails nothing it recorded passes.
 */
export function timingHealth(summary) {
  const state = summary.state ?? {};
  const power = state.power ?? summary.power;
  const reasons = [];
  const unknown = [];
  if (power === undefined) {
    unknown.push("power");
  } else if (power !== "ac") {
    reasons.push("on battery");
  }
  if (state.thermal !== undefined && state.thermal !== "nominal") {
    reasons.push(`thermal state ${state.thermal}`);
  }
  if (summary.busyMachine) {
    reasons.push(summary.busyMachine.replace(/^measured on a busy machine: ?/, "busy machine: "));
  }
  return { ok: reasons.length === 0, reasons, unknown };
}

// ------------------------------------------------------------------ series

/**
 * The series of these runs, oldest run first in each: one per device and
 * configuration family. { id, deviceKey, family, device, alias, class,
 * label, runs }. The label is the alias, with what tells the device's
 * families apart when it has more than one.
 */
export function seriesOf(summaries, keys = deviceKeys(summaries)) {
  const found = new Map();
  for (const s of summaries) {
    const deviceKey = keys.get(s);
    const family = familyOf(s);
    const id = `${deviceKey}|${family}`;
    if (!found.has(id)) {
      found.set(id, {
        id,
        deviceKey,
        family,
        alias: deviceName(s),
        class: s.device?.class,
        runs: [],
      });
    }
    found.get(id).runs.push(s);
  }
  const byDevice = new Map();
  for (const entry of found.values()) {
    byDevice.set(entry.deviceKey, [...(byDevice.get(entry.deviceKey) ?? []), entry]);
  }
  for (const families of byDevice.values()) {
    for (const entry of families) {
      entry.label =
        families.length < 2
          ? entry.alias
          : `${entry.alias} · ${familyLabel(entry, families)}`;
    }
  }
  return [...found.values()].sort(
    (a, b) =>
      a.alias.localeCompare(b.alias) ||
      (a.runs.at(-1).date < b.runs.at(-1).date ? 1 : -1),
  );
}

/** What sets a family apart from the device's other families, in words. */
function familyLabel(entry, families) {
  const latest = entry.runs.at(-1);
  const parts = [];
  for (const [field] of CONFIGURATION_FIELDS) {
    const values = new Set(
      families.map((f) => configurationValue(f.runs.at(-1), field) ?? ""),
    );
    const mine = configurationValue(latest, field);
    if (values.size > 1 && mine) {
      parts.push(mine);
    }
  }
  if (parts.length) {
    return parts.join(", ");
  }
  return entry.family === "-" ? "earlier runs" : `configuration ${entry.family.slice(0, 6)}`;
}

/** The series that holds a run. */
export const seriesIdOf = (summary, keys) =>
  `${keys.get(summary)}|${familyOf(summary)}`;

// ------------------------------------------------------------------ changes

/** What a version change is called in words, by configuration field. */
const VERSION_NAMES = { os: "OS", browser: "browser", gpuDriver: "GPU driver" };

/** "browser 142 → 143": a field's first version number, as its major when that differs. */
function versionChange(field, before, after) {
  const version = (text) => /\d+(?:\.\d+)*/.exec(String(text))?.[0];
  const b = version(before);
  const a = version(after);
  const name =
    field === "os" ? (osFamily(after) ?? VERSION_NAMES.os) : VERSION_NAMES[field];
  if (!a || !b || a === b) {
    return `${name ?? field} changed`;
  }
  const major = (v) => v.split(".")[0];
  return major(a) !== major(b)
    ? `${name} ${major(b)} → ${major(a)}`
    : `${name} ${b} → ${a}`;
}

/**
 * Where a series' line changes under it, from its runs (oldest first):
 * `version` where the configuration's key changed but not its series key
 * (OS, browser or driver versions: "browser 142 → 143"), and `hardware`
 * where the device's hardware key (or, in older runs, its GPU) changed.
 * Each: { index, kind, label }, the index into `runs`.
 */
export function changesIn(runs) {
  const out = [];
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i - 1];
    const b = runs[i];
    const hardware =
      a.device?.hardwareKey && b.device?.hardwareKey
        ? a.device.hardwareKey !== b.device.hardwareKey
        : a.hardware !== b.hardware;
    if (hardware) {
      const fields = b.device?.hardwareChanged;
      out.push({
        index: i,
        kind: "hardware",
        label: `hardware changed${fields?.length ? ` (${fields.join(", ")})` : b.hardware ? `: ${b.hardware}` : ""}`,
      });
    }
    if (a.configKey && b.configKey && a.configKey !== b.configKey) {
      const diffs = [];
      for (const field of ["os", "browser", "gpuDriver"]) {
        const before = a.configuration?.[field];
        const after = b.configuration?.[field];
        if (before !== after) {
          diffs.push(versionChange(field, before, after));
        }
      }
      out.push({
        index: i,
        kind: "version",
        label: diffs.length ? diffs.join(", ") : "configuration changed",
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ devices

/**
 * The devices of these runs, for the Devices table: { key, alias, class,
 * enrolled, runs, last, configurations, hardware }. `last` is the newest run;
 * `configurations` counts the device's families. Never a fingerprint.
 */
export function devicesOf(summaries, keys = deviceKeys(summaries)) {
  const found = new Map();
  for (const s of summaries) {
    const key = keys.get(s);
    const entry = found.get(key) ?? {
      key,
      alias: deviceName(s),
      runs: 0,
      families: new Set(),
    };
    entry.runs++;
    entry.families.add(familyOf(s));
    entry.class ??= s.device?.class;
    entry.enrolled ||= !!s.device?.id;
    entry.last = !entry.last || s.date >= entry.last.date ? s : entry.last;
    found.set(key, entry);
  }
  return [...found.values()]
    .map(({ families, ...entry }) => ({
      ...entry,
      class: entry.class,
      configurations: families.size,
      hardware: entry.last.hardware,
    }))
    .sort((a, b) => b.last.date.localeCompare(a.last.date));
}

// ------------------------------------------------------------------ verdicts

/** A change's word from its ratio and the scenes whose interval excludes no change. */
export function verdictOfChange({ ratio, better, worse }) {
  if (ratio === undefined) {
    return "none";
  }
  if (ratio < 1 && better > worse) {
    return "faster";
  }
  if (ratio > 1 && worse > better) {
    return "slower";
  }
  return "unclear";
}

/** A change's size without its sign: "8%" for small changes, "1.5×" for large ones, "12%" with a noun. */
function amountOf(ratio, noun) {
  if (noun) {
    return `${Math.round(Math.abs(ratio - 1) * 100)}%`;
  }
  const factor = ratio < 1 ? 1 / ratio : ratio;
  return factor < 1.2
    ? `${Math.round((factor - 1) * 100)}%`
    : `${factor.toFixed(factor < 10 ? 1 : 0)}×`;
}

/**
 * What several devices say about one metric, in words, and never an average
 * across them: `entries` is { device, ratio, better, worse } per device (the
 * device's own latest comparison, candidate over baseline; `better` and
 * `worse` count scenes whose interval excludes no change). Returns
 * { tone, text }. When the devices agree, the text gives the range of the
 * devices' own changes: "1.2× to 1.4× faster on all 3 devices". When they
 * don't: "Mixed: faster on laptop-a and desktop-b, slower on laptop-c". A
 * device with no ratio is left out of the verdict and named. `noun` names
 * what the metric measures when "faster" doesn't fit ("data", "memory").
 */
export function acrossDevices(entries, { noun } = {}) {
  const measured = entries.filter((e) => e.ratio !== undefined);
  const missing = entries.filter((e) => e.ratio === undefined);
  const note = missing.length
    ? ` (no comparison on ${list(missing.map((e) => e.device))})`
    : "";
  if (!measured.length) {
    return { tone: "none", text: `Not measured on any device${note}` };
  }
  const words = measured.map((e) => ({ ...e, word: verdictOfChange(e) }));
  const kinds = [...new Set(words.map((e) => e.word))];
  const better = noun ? `less ${noun}` : "faster";
  const worse = noun ? `more ${noun}` : "slower";
  if (kinds.length === 1) {
    const where =
      words.length === 1 ? `on ${words[0].device}` : `on all ${words.length} devices`;
    if (kinds[0] === "unclear") {
      return { tone: "unclear", text: `No clear change ${where}${note}` };
    }
    const amounts = words
      .map((e) => [Math.abs(Math.log(e.ratio)), amountOf(e.ratio, noun)])
      .sort((a, b) => a[0] - b[0])
      .map(([, text]) => text);
    const range =
      amounts[0] === amounts.at(-1) ? amounts[0] : `${amounts[0]} to ${amounts.at(-1)}`;
    return {
      tone: kinds[0],
      text: `${range} ${kinds[0] === "faster" ? better : worse} ${where}${note}`,
    };
  }
  const phrase = (word, label) => {
    const names = words.filter((e) => e.word === word).map((e) => e.device);
    return names.length ? `${label} on ${list(names)}` : undefined;
  };
  const parts = [
    phrase("faster", better),
    phrase("slower", worse),
    phrase("unclear", "no clear change"),
  ].filter(Boolean);
  return { tone: "mixed", text: `Mixed: ${parts.join(", ")}${note}` };
}

/** "a", "a and b", "a, b and c". */
export function list(names) {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
