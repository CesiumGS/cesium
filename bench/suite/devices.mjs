// A run's device, configuration and state (CS-733; docs/design/benchmark-devices-and-sharing.md,
// section 1). One hash used to mix all three, so a switch between battery and
// AC power started a new machine. Now:
//
//   device         one computer: a random ID, an alias the owner picked, its
//                  hardware fingerprint, the hash of that, and its class
//   configuration  what the software and settings were: OS, browser and its
//                  flags, driver, viewport, power plan, where the pages were
//                  served from. `configKey` hashes every field but the tools;
//                  `seriesKey` the same with the OS as its family and major
//                  version, the browser and driver as product names.
//   state          what the machine was doing: power source, battery, load,
//                  heat. Recorded and never part of a key.
//
// The device is enrolled once (`dyno device enroll`) into device.json beside
// the results store, outside the repository. Nothing here may carry a host
// name, a user name, a serial number, a GPU UUID, a MAC or an IP address:
// hardware is read field by field (never a whole listing), every text that
// comes from the machine is scrubbed, and the alias is refused when it is the
// host name or the user name.
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import {
  arch,
  cpus,
  homedir,
  hostname,
  tmpdir,
  totalmem,
  userInfo,
} from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import process from "node:process";
import {
  ALIAS_PATTERN,
  OS_NAMES,
  VENDORS,
  machineAlias,
  parseRunId,
  tryExec,
  vendorIn,
} from "./identity.mjs";

const hash = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : canonical(value))
    .digest("hex")
    .slice(0, 16);

/** JSON with every object's keys in order, so equal values hash alike. */
function canonical(value) {
  // eslint-disable-next-line no-unused-vars -- the replacer's first parameter
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

/** The home directory, as the environment gives it (tests give their own). */
const homeOf = (env = process.env) =>
  env.HOME ?? env.USERPROFILE ?? homedir();

/** Where the device's files live, outside the repository. */
export const deviceDirectory = (env = process.env) =>
  env.BENCH_DEVICE_DIR ?? join(homeOf(env), ".cesium-bench");

// --------------------------------------------------------------------- ids

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
export const DEVICE_ID = /^[a-z2-7]{26}$/;

/** 128 random bits in base32 (26 characters): it says nothing about the machine. */
export function newDeviceId(random = randomBytes) {
  const bytes = random(16);
  let bits = 0n;
  for (const b of bytes) {
    bits = (bits << 8n) | BigInt(b);
  }
  // 128 bits fill 25.6 base32 digits: pad with four zero bits, for 26.
  bits <<= 2n;
  let id = "";
  for (let i = 25; i >= 0; i--) {
    id += BASE32[Number((bits >> BigInt(i * 5)) & 31n)];
  }
  return id;
}

// ---------------------------------------------------------------- scrubbing

const SCRUBBED = [
  // GPU and other UUIDs, with or without nvidia-smi's "GPU-" prefix.
  /\b(?:GPU-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  // MAC addresses: colons or hyphens, dotted groups of four, or bare.
  /\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\b/gi,
  /\b[0-9a-f]{4}(?:\.[0-9a-f]{4}){2}\b/gi,
  /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12}\b/gi,
  // IPv4 and IPv6 addresses, IPv6 full or compressed (with "::").
  /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g,
  /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi,
  /(?:\b[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*\b)?(?:%[a-z0-9]+)?/gi,
];

/** Words from the fixed vocabulary that say nothing about who or where. */
const VOCABULARY = new Set([
  ...Object.values(OS_NAMES),
  ...VENDORS,
  "other",
  "laptop",
  "desktop",
  "unknown",
]);

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Text from the machine with anything that identifies it removed: UUIDs, MAC
 * and IP addresses, and the host name and user name when they appear in it.
 */
export function scrub(text, names = [], replacement = "") {
  let out = String(text ?? "");
  for (const pattern of SCRUBBED) {
    out = out.replace(pattern, replacement);
  }
  // Longest first, so "laptop.local" goes before "laptop". A name of any
  // length is removed where it stands alone (not inside a longer word, so a
  // one-letter user name doesn't eat every "a"); a name of four or more
  // characters is removed inside words too ("jdoe" in "jdoes-plan").
  // A name that is a word of the fixed vocabulary (a host called "mac") says
  // nothing, and removing it would break the records' own words.
  const sorted = [...new Set(names.map((n) => String(n ?? "").trim()))]
    .filter((n) => n && !VOCABULARY.has(n.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const pattern =
      name.length >= 4
        ? escapeRegExp(name)
        : `(?<![a-z0-9])${escapeRegExp(name)}(?![a-z0-9])`;
    out = out.replace(new RegExp(pattern, "gi"), replacement);
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

/** `scrub` over every string in a value (arrays and plain objects too). */
export function scrubDeep(value, names = []) {
  if (typeof value === "string") {
    return scrub(value, names);
  }
  if (Array.isArray(value)) {
    return value.map((v) => scrubDeep(v, names));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, scrubDeep(v, names)]),
    );
  }
  return value;
}

// ----------------------------------------------------------------- hardware

/** The GPU's architecture where the name says it; "unknown" otherwise. */
export function gpuArchitecture(vendor, description) {
  const d = String(description ?? "").toLowerCase();
  if (vendor === "apple") {
    return /\bm(\d+)\b/.exec(d)?.[0] ?? "unknown";
  }
  if (vendor === "nvidia") {
    const series = /\brtx\s*(\d)0\d0/.exec(d)?.[1];
    return (
      { 2: "turing", 3: "ampere", 4: "lovelace", 5: "blackwell" }[series] ??
      "unknown"
    );
  }
  return "unknown";
}

/** The adapters the OS lists: vendor, architecture and name, never an id. */
export function gpuAdapters({ platform, arch: cpuArch, exec = tryExec, names }) {
  const adapters = [];
  const add = (raw) => {
    const description = scrub(raw, names);
    if (!description) {
      return;
    }
    const vendor = vendorIn(description);
    adapters.push({
      vendor: vendor ?? "unknown",
      architecture: gpuArchitecture(vendor, description),
      description,
    });
  };
  const smi = exec("nvidia-smi", [
    "--query-gpu=name",
    "--format=csv,noheader",
  ]);
  for (const line of String(smi ?? "").split("\n")) {
    add(line);
  }
  if (!adapters.length) {
    if (platform === "darwin") {
      const listing = exec("system_profiler", ["SPDisplaysDataType"]) ?? "";
      for (const m of listing.matchAll(/^\s*Chipset Model:\s*(.+)$/gm)) {
        add(m[1]);
      }
    } else if (platform === "win32") {
      const listing = exec("powershell", [
        "-NoProfile",
        "-Command",
        "(Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join \"`n\"",
      ]);
      for (const line of String(listing ?? "").split("\n")) {
        add(line);
      }
    } else {
      const listing = exec("lspci", []) ?? "";
      for (const line of listing.split("\n")) {
        if (/vga|3d|display/i.test(line)) {
          add(line.replace(/^[^:]*:[^:]*:\s*/, ""));
        }
      }
    }
  }
  if (!adapters.length && platform === "darwin" && cpuArch === "arm64") {
    adapters.push({ vendor: "apple", architecture: "unknown", description: "Apple silicon" });
  }
  // Strongest first, by vendor, so the class names the discrete GPU.
  const rank = (a) => {
    const i = VENDORS.indexOf(a.vendor);
    return i < 0 ? VENDORS.length : i;
  };
  return adapters.sort((a, b) => rank(a) - rank(b));
}

/** "laptop" when the OS reports a battery, "desktop" when it reports none, else "unknown". */
export function machineForm({ platform, exec = tryExec, hasBattery } = {}) {
  if (hasBattery !== undefined) {
    return hasBattery ? "laptop" : "desktop";
  }
  if (platform === "darwin") {
    const batt = exec("pmset", ["-g", "batt"]);
    return batt === undefined
      ? "unknown"
      : /InternalBattery/i.test(batt)
        ? "laptop"
        : "desktop";
  }
  if (platform === "win32") {
    const batt = exec("powershell", [
      "-NoProfile",
      "-Command",
      "(Get-CimInstance Win32_Battery | Measure-Object).Count",
    ]);
    return batt === undefined ? "unknown" : Number(batt) > 0 ? "laptop" : "desktop";
  }
  if (platform === "linux") {
    const batt = exec("sh", ["-c", "ls /sys/class/power_supply 2>/dev/null"]);
    return batt === undefined ? "unknown" : /^BAT/m.test(batt) ? "laptop" : "desktop";
  }
  return "unknown";
}

const safeUser = () => {
  try {
    return userInfo().username;
  } catch {
    return "";
  }
};

/**
 * The names that say who or where a machine is: its host name (whole, short
 * and without `.local`), the user name from the OS and from the environment
 * (USER, USERNAME, LOGNAME), Windows' COMPUTERNAME and the home directory's
 * last part.
 */
export const ownNames = ({
  host = hostname(),
  user = safeUser(),
  env = process.env,
} = {}) =>
  [
    ...new Set(
      [
        host,
        String(host).split(".")[0],
        String(host).replace(/\.local$/i, ""),
        user,
        env.USER,
        env.USERNAME,
        env.LOGNAME,
        env.COMPUTERNAME,
        basename(homeOf(env)),
      ]
        .map((n) => String(n ?? "").trim())
        .filter(Boolean),
    ),
  ];

/**
 * A path for output: the home directory shortened to `~`, since its last
 * part is usually the user name. A path outside the home directory is
 * shown with any of the machine's names in it replaced.
 */
export function displayPath(path, env = process.env) {
  const home = homeOf(env);
  const full = resolve(String(path));
  for (const base of [home, safeRealpath(home)]) {
    if (base && (full === base || full.startsWith(base + sep))) {
      return `~${full.slice(base.length)}`;
    }
  }
  return scrub(full, ownNames({ env }), "<name>");
}

function safeRealpath(path) {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/**
 * The machine's fingerprint, read from the OS (docs/design, section 1):
 * the OS family and architecture (not its version), the CPU model, cores,
 * memory, the adapters and the form. No serial number, UUID, MAC or IP.
 */
export function readHardware({
  platform = process.platform,
  cpuArch = arch(),
  cpuList = cpus(),
  memoryBytes = totalmem(),
  exec = tryExec,
  names = ownNames(),
  form,
} = {}) {
  return {
    platform: `${OS_NAMES[platform] ?? "other"}-${cpuArch}`,
    cpu: scrub(cpuList[0]?.model, names),
    cores: cpuList.length,
    memoryGiB: Math.round(memoryBytes / 2 ** 30),
    gpus: gpuAdapters({ platform, arch: cpuArch, exec, names }),
    form: form ?? machineForm({ platform, exec }),
    source: "os",
  };
}

/** A hash of the fingerprint: identical machines share it and stay two devices. */
export const hardwareKey = (hardware) => hash(hardware);

const slug = (text) =>
  String(text ?? "unknown")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unknown";

/** `<gpu vendor>-<gpu architecture>-<form>`: the stratum for studies and the facet for charts. */
export function deviceClass(hardware) {
  const gpu = hardware.gpus?.[0];
  return [slug(gpu?.vendor), slug(gpu?.architecture), slug(hardware.form)].join(
    "-",
  );
}

// ---------------------------------------------------------------- the alias

/**
 * Why `alias` can't name a device, or undefined. An alias is short, lowercase
 * and never the host name or the user name: those say who or where.
 */
export function aliasProblem(alias, names = ownNames()) {
  if (typeof alias !== "string" || !alias) {
    return "an alias: lowercase letters, digits and hyphens, at most 32 (for example laptop-a)";
  }
  if (!new RegExp(`^${ALIAS_PATTERN}$`).test(alias) || alias.length > 32) {
    return "an alias: lowercase letters, digits and hyphens, at most 32 (for example laptop-a)";
  }
  if (names.some((n) => aliasNames(alias, n))) {
    // The message doesn't repeat the alias: it holds a name.
    return "that alias holds this computer's host name or your user name: an alias must not say who or where the machine is. Pick a role-like name, such as laptop-a.";
  }
  return undefined;
}

/** A name as an alias would spell it: "Austin's MacBook Pro" → "austins-macbook-pro". */
const aliasForm = (name) =>
  String(name ?? "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Whether `alias` holds `name`: equal to it, holding it as whole hyphenated
 * words, or, for a name of four or more characters, anywhere in it. A name
 * that is a word of the fixed vocabulary ("mac") counts only when equal.
 */
function aliasNames(alias, name) {
  const n = aliasForm(name);
  if (!n) {
    return false;
  }
  if (alias === n) {
    return true;
  }
  if (VOCABULARY.has(n)) {
    return false;
  }
  return n.length >= 4
    ? alias.includes(n)
    : `-${alias}-`.includes(`-${n}-`);
}

// ------------------------------------------------------------ the device file

const DEVICE_FILE = "device.json";
const LEGACY_FILE = "legacy.json";

/**
 * The enrolled device, or undefined. A file that is there but unreadable
 * throws: a run must not quietly become a different device.
 */
export function readDevice(directory = deviceDirectory(), env = process.env) {
  const file = join(directory, DEVICE_FILE);
  if (!existsSync(file)) {
    return undefined;
  }
  let device;
  try {
    device = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(
      `${displayPath(file, env)} isn't readable (${error.name}). Move it aside and enroll again, or restore it.`,
      { cause: error },
    );
  }
  if (
    !device ||
    !DEVICE_ID.test(String(device.id)) ||
    aliasProblem(device.alias, []) !== undefined
  ) {
    throw new Error(
      `${displayPath(file, env)} doesn't hold a device (an id and an alias). Move it aside and enroll again, or restore it.`,
    );
  }
  return device;
}

/** The legacy claim, or undefined: the device ID and the fields it matched on. */
export function readLegacyClaim(directory = deviceDirectory()) {
  const file = join(directory, LEGACY_FILE);
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** The alias runs use: the enrolled device's, else BENCH_MACHINE or the default. */
export const runAlias = ({
  env = process.env,
  directory = deviceDirectory(env),
} = {}) => readDevice(directory, env)?.alias ?? machineAlias({ env });

/**
 * What old runs hold that says which machine they ran on: the alias runs had
 * before enrollment (in their `machine` field and file name) and the
 * hardware fields.
 */
export function legacyMatch(hardware, alias) {
  return {
    ...(alias ? { alias } : {}),
    cpu: hardware.cpu,
    cores: hardware.cores,
    memoryGiB: hardware.memoryGiB,
    ...(hardware.gpus?.[0] ? { gpu: hardware.gpus[0].description } : {}),
  };
}

const normal = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Whether an old run is from the machine `match` describes. The CPU, cores
 * and memory must be equal. A run named with an alias (CS-390) must carry
 * the alias this machine had before enrollment: two machines of one model
 * differ only there. A run from before aliases must also have GPU text that
 * agrees with the device's (the browser's wording can differ, so one
 * contains the other); with no GPU text on either side it can't tell, and
 * doesn't claim the run.
 */
export function legacyMatches(results, match, fileAlias) {
  const e = results?.environment ?? {};
  if (
    !match ||
    e.cpu !== match.cpu ||
    e.cores !== match.cores ||
    e.memoryGiB !== match.memoryGiB
  ) {
    return false;
  }
  const theirs = normal(e.adapter?.description);
  const ours = normal(match.gpu);
  const gpuAgrees = theirs.includes(ours) || ours.includes(theirs);
  const runAlias = results?.machine ?? fileAlias;
  if (runAlias) {
    return runAlias === match.alias && (!theirs || !ours || gpuAgrees);
  }
  return Boolean(theirs && ours && gpuAgrees);
}

/**
 * Enrolls this machine: a random ID, the alias, the live hardware and its
 * class, written once to device.json (never overwritten) with a record of
 * which old runs it claims in legacy.json. No result file changes.
 */
export function enrollDevice({
  directory = deviceDirectory(),
  alias,
  label,
  cls,
  hardware = readHardware(),
  names = ownNames(),
  now = new Date(),
  random = randomBytes,
  env = process.env,
  previousAlias = machineAlias({ env }),
  write = true,
}) {
  const problem = aliasProblem(alias, names);
  if (problem) {
    throw new Error(problem);
  }
  if (cls !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cls)) {
    throw new Error(`--class "${cls}": lowercase letters, digits and hyphens`);
  }
  const existing = readDevice(directory, env);
  if (existing) {
    throw new Error(
      `this machine is already enrolled as "${existing.alias}" (an alias is fixed once enrolled, so run ids stay valid). To start over, move ${displayPath(join(directory, DEVICE_FILE), env)} aside.`,
    );
  }
  const device = {
    version: 1,
    id: newDeviceId(random),
    alias,
    ...(label ? { label: scrub(label, names) } : {}),
    class: cls ?? deviceClass(hardware),
    hardware,
    hardwareKey: hardwareKey(hardware),
    enrolled: now.toISOString(),
  };
  // The alias earlier runs had is held to the same rule as the new one: one
  // that holds the host or user name isn't written into the claim (the runs
  // that carry it are then not claimed). Not reported when an existing claim
  // is kept, since that claim is another device's.
  const aliasProblemFound = Boolean(
    previousAlias && aliasProblem(previousAlias, names),
  );
  const aliasDropped = aliasProblemFound;
  const claim = {
    version: 1,
    device: device.id,
    match: legacyMatch(hardware, aliasDropped ? undefined : previousAlias),
    claimed: now.toISOString(),
  };
  if (!write) {
    return { device, claim, written: false, claimKept: false, aliasDropped };
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // "wx": two enrollments at once can't both win.
  writeFileSync(
    join(directory, DEVICE_FILE),
    `${JSON.stringify(device, null, 2)}\n`,
    { flag: "wx", mode: 0o600 },
  );
  chmodSync(join(directory, DEVICE_FILE), 0o600);
  // A claim is never replaced: after a device file is moved aside, the old
  // runs stay with the device that claimed them, and the new one claims none.
  let claimKept = false;
  try {
    writeFileSync(
      join(directory, LEGACY_FILE),
      `${JSON.stringify(claim, null, 2)}\n`,
      { flag: "wx", mode: 0o600 },
    );
  } catch (error) {
    if (error.code !== "EEXIST") {
      throw error;
    }
    claimKept = true;
  }
  return {
    device,
    claim: claimKept ? readLegacyClaim(directory) : claim,
    written: true,
    claimKept,
    aliasDropped: aliasDropped && !claimKept,
  };
}

/**
 * Whether `directory` is under the system's temporary folder: the only place
 * a `--fake` enrollment may write (a test's own folder).
 */
export function isTemporary(directory, env = process.env) {
  const full = resolve(directory);
  const home = homeOf(env);
  const homes = [resolve(home), safeRealpath(home)].filter(Boolean);
  // The default device folder is never temporary, whatever TMPDIR says.
  if (homes.some((h) => full === join(h, ".cesium-bench"))) {
    return false;
  }
  // A temporary root that is the home folder or one of its ancestors (a
  // TMPDIR set to "/" or to ~) would make the real folder look temporary.
  // The other way round, a home folder inside the temporary root (HOME=/tmp,
  // or a CI home under it) drops every root too, so nothing counts as
  // temporary there and --fake writes nothing, even to a test's own folder.
  const roots = [tmpdir(), safeRealpath(tmpdir())]
    .filter(Boolean)
    .filter((root) => !homes.some((h) => h === root || h.startsWith(root + sep)));
  let probe = full;
  while (!existsSync(probe) && dirname(probe) !== probe) {
    probe = dirname(probe);
  }
  const real = join(safeRealpath(probe) ?? probe, full.slice(probe.length));
  return roots.some((root) =>
    [full, real].some((p) => p === root || p.startsWith(root + sep)),
  );
}

/** The fields of the enrolled hardware that differ from the live one. */
export function hardwareDifferences(enrolled, live) {
  const out = [];
  for (const key of ["platform", "cpu", "cores", "memoryGiB", "form"]) {
    if (enrolled[key] !== live[key]) {
      out.push(key);
    }
  }
  if (canonical(enrolled.gpus) !== canonical(live.gpus)) {
    out.push("gpus");
  }
  return out;
}

/**
 * A run's `device` record: the enrolled device and the live hardware. A
 * difference from enrollment is recorded, not absorbed (a memory upgrade, a
 * new GPU): Trends marks it. With no enrollment the record has no `id`, and
 * says so.
 */
export function deviceRecord({ enrolled, alias, hardware }) {
  const key = hardwareKey(hardware);
  if (!enrolled) {
    return {
      enrolled: false,
      alias,
      hardware,
      hardwareKey: key,
      class: deviceClass(hardware),
    };
  }
  return {
    id: enrolled.id,
    alias: enrolled.alias,
    ...(enrolled.label ? { label: enrolled.label } : {}),
    hardware,
    hardwareKey: key,
    class: enrolled.class,
    ...(key !== enrolled.hardwareKey
      ? {
          hardwareChanged: {
            enrolledKey: enrolled.hardwareKey,
            fields: hardwareDifferences(enrolled.hardware, hardware),
          },
        }
      : {}),
  };
}

// ------------------------------------------------------------ configuration

/**
 * The OS as a Trends series follows it: the family and its major version,
 * never a build, a date or a patch release. Reads the run's own form,
 * `<os.version()> (<platform> <release>, <arch>)`:
 *
 *   Darwin Kernel Version 25.1.0: Tue Oct 14 …; root:xnu-… (darwin 25.1.0, arm64)  → darwin 25 arm64
 *   Windows 11 Pro (win32 10.0.26100, x64)                                     → windows 11 x64
 *   #1 SMP PREEMPT_DYNAMIC Debian 6.1.115-1 (linux 6.1.0-27-amd64, x64)       → linux 6 x64
 *
 * A text in another form keeps only its first word and first number.
 */
export function osSeries(text) {
  if (typeof text !== "string") {
    return text;
  }
  const tail = /\((darwin|win32|linux|[a-z0-9]+) ([^,()]*), ([a-z0-9_]+)\)\s*$/i.exec(
    text,
  );
  if (tail) {
    const [, platform, release, cpuArch] = tail;
    const major =
      platform === "win32"
        ? /\bWindows (\d+|Server \d{4})\b/i.exec(text)?.[1] ??
          release.split(".")[0]
        : release.split(".")[0];
    const family = platform === "win32" ? "windows" : platform.toLowerCase();
    return `${family} ${String(major).toLowerCase()} ${cpuArch}`;
  }
  const word = /[a-z]+/i.exec(text)?.[0]?.toLowerCase() ?? "";
  const number = /\d+/.exec(text)?.[0] ?? "";
  return `${word} ${number}`.trim();
}

/**
 * A product name without its version: "chrome 142.0.7444.60" → "chrome",
 * "Microsoft Edge 142.0.1" → "microsoft edge". A text that is only a
 * version (nvidia-smi's driver, "566.36") gives "present".
 */
export function productName(text) {
  if (typeof text !== "string") {
    return text;
  }
  const name = text
    .replace(/\bv?\d+(?:[.\-_]\d+)*\b/gi, " ")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return name || "present";
}

/**
 * What the software and settings were, from a run's `environment` (new or
 * old: it already holds all of it). `servedFrom` is the machine whose
 * servers the pages came from (CS-407: "served remotely" is configuration).
 * `tools` are recorded and never keyed.
 */
export function configurationOf(
  environment,
  { servedFrom, names = ownNames() } = {},
) {
  // Every text from the machine is scrubbed: a power plan is often named
  // after its owner, and an OS string can carry a host name.
  const e = scrubDeep(environment ?? {}, names);
  const fields = {
    os: e.os,
    browser: e.browser,
    browserMode: e.browserMode,
    browserArgs: e.browserArgs,
    uncappedArgs: e.uncappedArgs,
    viewport: e.viewport,
    gpuDriver: e.gpuDriver,
    gpuMaxClockMHz: e.gpuMaxClockMHz,
    powerPlan: e.powerPlan,
    ...(servedFrom ? { servedFrom: scrub(servedFrom, names) } : {}),
  };
  const defined = Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  );
  // The series form: named parts, never a regex over the whole text.
  const series = { ...defined };
  if ("os" in series) {
    series.os = osSeries(series.os);
  }
  for (const key of ["browser", "gpuDriver"]) {
    if (key in series) {
      series[key] = productName(series[key]);
    }
  }
  return {
    ...defined,
    ...(e.tools ? { tools: e.tools } : {}),
    configKey: hash(defined),
    seriesKey: hash(series),
  };
}

// -------------------------------------------------------------------- state

/** "ac", "battery" or undefined (not recorded), from either generation of the record. */
export function powerSource(environment) {
  const e = environment ?? {};
  const given = e.machineState?.power ?? e.power;
  if (typeof given !== "string") {
    return undefined;
  }
  return /battery/i.test(given) && !/no battery/i.test(given)
    ? "battery"
    : /\bac\b/i.test(given)
      ? "ac"
      : undefined;
}

/**
 * The state before the run, from an environment's own record of it: power
 * source, battery, load, thermal state and the idle window. Never a key.
 */
export function stateOf(environment, extra = {}, names = ownNames()) {
  const e = scrubDeep(environment ?? {}, names);
  const s = e.machineState ?? {};
  const power = powerSource(e);
  const idle = e.idle ?? {};
  const before = {
    ...(power ? { power } : {}),
    ...(s.battery !== undefined ? { battery: s.battery } : {}),
    ...(s.loadAverage ? { loadAverage: s.loadAverage } : {}),
    ...(s.thermal ? { thermal: s.thermal } : {}),
    ...(s.memoryPressure ? { memoryPressure: s.memoryPressure } : {}),
    ...(s.gpuComputeProcesses !== undefined
      ? { gpuComputeProcesses: s.gpuComputeProcesses }
      : {}),
    ...(idle.gpuTemperatureMaxC !== undefined
      ? { idleGpuTemperatureC: idle.gpuTemperatureMaxC }
      : {}),
    ...(idle.gpuHeadroomMinC !== undefined
      ? { idleGpuHeadroomC: idle.gpuHeadroomMinC }
      : {}),
    ...(idle.cpuUtilityMean !== undefined
      ? { idleCpuUtility: Math.round(idle.cpuUtilityMean * 10) / 10 }
      : {}),
  };
  return { before, ...extra };
}

/** A run's `device`, `configuration` and `state` from its environment. */
export function runRecords({
  environment,
  enrolled,
  alias,
  hardware,
  servedFrom,
  names = ownNames(),
}) {
  return {
    // The device's texts are scrubbed where they are made (readHardware,
    // the label at enrollment) and its alias checked (aliasProblem).
    device: deviceRecord({ enrolled, alias, hardware }),
    configuration: configurationOf(environment, { servedFrom, names }),
    state: stateOf(environment, {}, names),
  };
}

// ------------------------------------------------------------ old runs, read

/**
 * An old run's identity, derived: the configuration and state from its
 * environment, and, when `claim` (legacy.json) matches its hardware, the
 * device that enrolled. The run file isn't changed.
 */
export function legacyIdentity(results, claim, device, fileAlias) {
  const environment = results.environment ?? {};
  const claimed =
    claim &&
    device &&
    claim.device === device.id &&
    legacyMatches(results, claim.match, fileAlias);
  return {
    ...(claimed
      ? { device: { id: device.id, alias: device.alias, class: device.class } }
      : {}),
    configuration: configurationOf(environment, {
      servedFrom: results.servedFrom ?? results.machine,
    }),
    state: stateOf(environment),
  };
}

/** A run's device: its own record, else the claim's, else none. */
export function runDevice(results, claim, device, fileAlias) {
  if (results.device) {
    return results.device;
  }
  return legacyIdentity(results, claim, device, fileAlias).device;
}

/**
 * Every run in a results store, with its device read through the claim.
 * Reads each result file; no file is changed.
 */
export function readStore(directory, claim, device) {
  if (!existsSync(directory)) {
    return [];
  }
  const rows = [];
  for (const name of readdirSync(directory)) {
    const parsed = name.endsWith(".json") ? parseRunId(name) : undefined;
    if (!parsed) {
      continue;
    }
    let results;
    try {
      results = JSON.parse(readFileSync(join(directory, name), "utf8"));
    } catch {
      continue;
    }
    const found = runDevice(results, claim, device, parsed.machine);
    rows.push({
      id: parsed.id,
      date: parsed.date,
      machine: results.machine ?? parsed.machine,
      ...(found ? { device: found } : {}),
      legacy: !results.device,
    });
  }
  return rows.sort((a, b) => b.date - a.date);
}

/**
 * `runRecords` for a run in progress: reads the enrolled device and the live
 * hardware. The run's `machine` (its alias) comes from the identity. It also
 * returns the run's `environment`, scrubbed of the machine's names (a power
 * plan is often named after its owner): spread the result into the run's
 * results, and the scrubbed copy replaces the raw one.
 */
export function identityRecords({
  environment,
  identity,
  env = process.env,
  prepared = prepareDevice({ env }),
  names = ownNames({ env }),
}) {
  return {
    ...runRecords({
      environment,
      enrolled: prepared.enrolled,
      alias: identity.machine,
      hardware: prepared.hardware,
      servedFrom: identity.servedFrom,
      names,
    }),
    environment: scrubDeep(environment ?? {}, names),
  };
}

/**
 * The enrolled device and the live hardware, read once before a run
 * measures, so an unreadable device file stops it before the work.
 */
export function prepareDevice({ env = process.env } = {}) {
  return {
    enrolled: readDevice(deviceDirectory(env), env),
    hardware: readHardware({ names: ownNames({ env }) }),
  };
}

/**
 * The value of BENCH_MACHINE that the enrolled device's alias overrides, for
 * a warning, or undefined.
 */
export function shadowedAlias({ env = process.env } = {}) {
  const given = env.BENCH_MACHINE?.trim().toLowerCase();
  const enrolled = readDevice(deviceDirectory(env), env);
  return given && enrolled && given !== enrolled.alias ? given : undefined;
}
