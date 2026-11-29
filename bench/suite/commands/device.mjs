// `dyno device enroll`, `show` and `list` (CS-733;
// docs/design/benchmark-devices-and-sharing.md, section 1).
//
// enroll   give this computer its identity: a random ID, an alias you pick
//          (never the host name or the user name), its hardware fingerprint
//          and class. Once; the alias is fixed afterward.
// show     the enrolled device, whether its hardware changed, and how many
//          old runs read under it
// list     the devices the store's runs came from
//
// Everything is written to device.json and legacy.json beside the results
// store, outside the repository. No result file changes. Nothing prompts.
import { join } from "node:path";
import { resultsDirectory } from "../studyVerdict.mjs";
import { runDirectories } from "../storage/paths.mjs";
import {
  deviceClass,
  deviceDirectory,
  displayPath,
  enrollDevice,
  hardwareDifferences,
  hardwareKey,
  isTemporary,
  ownNames,
  readDevice,
  readHardware,
  readLegacyClaim,
  readStore,
} from "../devices.mjs";
import { DynoError } from "./dispatch.mjs";

/** The fingerprint `--fake` reports: no reading of this machine. */
const FAKE_HARDWARE = {
  platform: "examplos-arm64",
  cpu: "Example 10-core CPU",
  cores: 10,
  memoryGiB: 32,
  gpus: [
    {
      vendor: "examplevendor",
      architecture: "gen-3",
      description: "Example GPU 16-core",
    },
  ],
  form: "laptop",
  source: "os",
};

const hardwareOf = (ctx) =>
  ctx.fake ? FAKE_HARDWARE : readHardware({ names: ownNames({ env: ctx.env }) });

const refuse = (error) => {
  throw new DynoError("usage", error.message);
};

/** One line that says what the hardware is, without the values a pull request mustn't carry. */
const describe = (h) =>
  `${h.platform}, ${h.cores} cores, ${h.memoryGiB} GiB, ${h.gpus?.[0]?.description ?? "no GPU found"}, ${h.form}`;

export function enroll(ctx) {
  const { opts, env } = ctx;
  if (opts.alias === undefined || opts.alias === true) {
    throw new DynoError(
      "usage",
      "enroll needs --alias <name>: a short, role-like name such as laptop-a (not the host name or your user name)",
    );
  }
  const directory = deviceDirectory(env);
  // --fake never enrolls this machine: the alias would be fixed for good, on
  // made-up hardware. It writes only to a temporary folder a test gives.
  const write = !ctx.fake || isTemporary(directory, env);
  let enrolled;
  try {
    enrolled = enrollDevice({
      directory,
      alias: String(opts.alias),
      ...(typeof opts.label === "string" ? { label: opts.label } : {}),
      ...(typeof opts.class === "string" ? { cls: opts.class } : {}),
      hardware: hardwareOf(ctx),
      names: ownNames({ env }),
      env,
      write,
    });
  } catch (error) {
    return refuse(error);
  }
  const { device, claim } = enrolled;
  const legacy = readStore(resultsDirectory(env), claim, device).filter(
    (r) => r.legacy && r.device,
  );
  const files = `${displayPath(join(directory, "device.json"), env)} and legacy.json (outside the repository)`;
  return {
    enrolled: enrolled.written,
    ...(enrolled.written ? {} : { fake: true }),
    device: {
      id: device.id,
      alias: device.alias,
      class: device.class,
      hardwareKey: device.hardwareKey,
    },
    legacyRuns: legacy.length,
    claimKept: enrolled.claimKept,
    aliasDropped: enrolled.aliasDropped,
    lines: [
      enrolled.written
        ? `enrolled ${device.alias} (class ${device.class})`
        : `--fake: would enroll ${device.alias} (class ${device.class}); nothing written`,
      `  id        ${device.id}`,
      `  hardware  ${describe(device.hardware)}`,
      enrolled.written ? `  files     ${files}` : `  files     none (${files} untouched)`,
      enrolled.claimKept
        ? "  legacy.json already holds another device's claim: kept, so earlier runs stay with that device"
        : `  ${legacy.length} earlier run${legacy.length === 1 ? "" : "s"} in the store read under this device; no result file changed`,
      ...(enrolled.aliasDropped
        ? [
            "  the alias earlier runs had isn't a valid alias or holds a host or user name, so it isn't recorded: runs that carry an alias aren't claimed",
          ]
        : []),
      ...(enrolled.written
        ? ["From the next run, the run's id ends with this alias."]
        : []),
    ],
  };
}

export function show(ctx) {
  const { env } = ctx;
  const directory = deviceDirectory(env);
  let device;
  try {
    device = readDevice(directory, env);
  } catch (error) {
    throw new DynoError("problem", error.message);
  }
  const live = hardwareOf(ctx);
  if (!device) {
    return {
      enrolled: false,
      hardwareKey: hardwareKey(live),
      class: deviceClass(live),
      lines: [
        "this machine isn't enrolled",
        `  hardware  ${describe(live)}`,
        "  enroll it with: dyno device enroll --alias <name>",
      ],
    };
  }
  const changed = hardwareDifferences(device.hardware, live);
  const claim = readLegacyClaim(directory);
  const legacy = readStore(resultsDirectory(env), claim, device).filter(
    (r) => r.legacy && r.device,
  );
  return {
    enrolled: true,
    device: {
      id: device.id,
      alias: device.alias,
      ...(device.label ? { label: device.label } : {}),
      class: device.class,
      hardware: device.hardware,
      hardwareKey: device.hardwareKey,
      enrolled: device.enrolled,
    },
    hardwareChanged: changed,
    legacyRuns: legacy.length,
    lines: [
      `${device.alias}${device.label ? ` (${device.label})` : ""}, class ${device.class}`,
      `  id        ${device.id}`,
      `  enrolled  ${device.enrolled}`,
      `  hardware  ${describe(device.hardware)}`,
      changed.length
        ? `  hardware now differs from enrollment: ${changed.join(", ")}. Runs record it, and Trends marks the change.`
        : "  hardware matches enrollment",
      `  ${legacy.length} earlier run${legacy.length === 1 ? "" : "s"} read under this device (legacy claim)`,
    ],
  };
}

export function list(ctx) {
  const { env } = ctx;
  const directory = deviceDirectory(env);
  let device;
  try {
    device = readDevice(directory, env);
  } catch (error) {
    throw new DynoError("problem", error.message);
  }
  const claim = readLegacyClaim(directory);
  const groups = new Map();
  // Every run: the legacy folder's and each device's in the store (CS-734).
  const stored = runDirectories(resultsDirectory(env)).flatMap((d) =>
    readStore(d, claim, device),
  );
  for (const row of stored) {
    const key = row.device?.id ?? `alias:${row.device?.alias ?? row.machine ?? ""}`;
    const g = groups.get(key) ?? {
      id: row.device?.id ?? null,
      alias: row.device?.alias ?? row.machine ?? null,
      class: row.device?.class ?? null,
      runs: 0,
      claimedLegacy: 0,
    };
    g.runs++;
    if (row.legacy && row.device?.id) {
      g.claimedLegacy++;
    }
    groups.set(key, g);
  }
  if (device && !groups.has(device.id)) {
    groups.set(device.id, {
      id: device.id,
      alias: device.alias,
      class: device.class,
      runs: 0,
      claimedLegacy: 0,
    });
  }
  const devices = [...groups.values()]
    .map((g) => ({
      ...g,
      enrolled: g.id !== null,
      here: device !== undefined && g.id === device.id,
    }))
    .sort((a, b) => b.runs - a.runs);
  const rows = devices.map((d) => [
    d.here ? "*" : "",
    d.alias ?? "(before ids)",
    d.id ? "enrolled" : "not enrolled",
    d.class ?? "",
    String(d.runs),
    String(d.claimedLegacy),
  ]);
  const head = ["", "alias", "state", "class", "runs", "legacy runs"];
  const width = head.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i].length)),
  );
  const line = (r) => r.map((c, i) => c.padEnd(width[i])).join("  ").trimEnd();
  return {
    devices,
    lines: devices.length
      ? [line(head), ...rows.map(line), "* this machine"]
      : ["no devices yet: enroll this one with dyno device enroll --alias <name>"],
  };
}
