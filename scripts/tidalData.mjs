// NOAA's VDatum tidal surfaces, an optional dataset of `npm run setup`
// (CS-1745; the owner's answer to CS-255: fetch from NOAA in setup, re-host
// nothing). Off by default; `--tidal` turns it on:
//
//   npm run setup -- --tidal                 every pinned region (about 794 MB)
//   npm run setup -- --tidal=NYNJhbr34_8301  the regions named (scripts/tidalRegions.mjs)
//   npm run setup -- --tidal NYNJhbr34_8301  the same
//
// Each region's zip is downloaded from vdatum.noaa.gov as NOAA serves it,
// checked against its pinned length and SHA-256 by the one verified fetcher
// (scripts/verifiedDownload.mjs: a stall timeout, retries, no redirects), and
// kept as it is in the store outside the repository (`<store>/tidal/`, or
// TIDAL_DATA_DIR): no unpacking, nothing derived, nothing committed. NOAA's
// terms (https://vdatum.noaa.gov/download_agreement.html, read 2026-12-05;
// handbook/src/sources.ts records them) say nothing against fetching the data
// for this use. They ask that what comes from it names NOAA/NOS as its origin
// (NOTICE.txt and the frame's credit do), bar claiming proprietary rights in
// it, and give no warranty.
//
// The surfaces are read by `loadTidalSurfaces`, which opens each zip, reads
// the few grids it needs, and builds the engine's `tidalSurfaces`. A region's
// grids unpack to between about 60 MB and 1.5 GB (all fifty: 7.6 GB), so
// load by area and by datum.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { parseGtx, tidalSurfaces } from "../packages/crs/src/engineering/tidal.ts";
import { setupStorePath } from "./setupStore.mjs";
import {
  TIDAL_ORIGIN,
  TIDAL_PAGE,
  TIDAL_REGIONS,
  TIDAL_TERMS,
  TIDAL_UNCERTAINTY_PAGE,
} from "./tidalRegions.mjs";
import { unzipMembers } from "./stepSamples.mjs";
import { verifiedDownload } from "./verifiedDownload.mjs";

/** The flag that turns the dataset on. */
export const TIDAL_FLAG = "--tidal";

/** The command that fetches it, as messages say it. */
export const TIDAL_COMMAND = "npm run setup -- --tidal";

/** What the store records about itself; a store of another format is fetched again. */
export const TIDAL_FORMAT = 1;

const MANIFEST_FILE = "tidal.json";
const NOTICE_FILE = "NOTICE.txt";

/** The store's folder: TIDAL_DATA_DIR, else `tidal` under the setup root. */
export function tidalDataDirectory(env = process.env) {
  return env.TIDAL_DATA_DIR || setupStorePath(env, "tidal");
}

const sha256Of = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Which regions setup's arguments ask for: `undefined` without the flag (off),
 * every pinned region for `--tidal` alone (the next argument absent or
 * another flag) or `--tidal=all`, else the names given, as `--tidal=<a,b>`
 * or `--tidal <a,b>`, as `--grids` takes them. Throws, naming it, for a
 * region that isn't pinned, so a stray word after the flag is refused rather
 * than taken for every region. Setup calls it before any work.
 *
 * @param {readonly string[]} argv
 * @param {readonly { name: string }[]} [regions]
 * @returns {string[] | undefined}
 */
export function tidalRequested(argv, regions = TIDAL_REGIONS) {
  const at = argv.findIndex((a) => a === TIDAL_FLAG || a.startsWith(`${TIDAL_FLAG}=`));
  if (at < 0) {
    return undefined;
  }
  const flag = argv[at];
  const next = argv[at + 1];
  const value = flag.includes("=")
    ? flag.slice(flag.indexOf("=") + 1)
    : next !== undefined && !next.startsWith("-")
      ? next
      : "all";
  const all = regions.map(({ name }) => name);
  if (value === "all") {
    return all;
  }
  const names = value.split(",").filter((name) => name !== "");
  if (names.length === 0) {
    throw new Error(
      `${TIDAL_FLAG}= names no region; use ${TIDAL_FLAG} for all of them or ${TIDAL_FLAG}=<region>[,<region>…]`,
    );
  }
  for (const name of names) {
    if (!all.includes(name)) {
      throw new Error(
        `${TIDAL_FLAG}: ${name} isn't a pinned VDatum region (scripts/tidalRegions.mjs lists them)`,
      );
    }
  }
  return [...new Set(names)];
}

/** NOTICE.txt: what the folder holds, where it came from, and NOAA's terms. */
export function tidalNotice(regions = TIDAL_REGIONS) {
  return `NOAA/NOS VDatum tidal surfaces
${TIDAL_PAGE}

These zips are NOAA/NOS's VDatum regional grids (the topography of the sea
surface and the tidal datums MLLW, MLW, MHW and MHHW), from NOAA's National
Geodetic Survey, Office of Coast Survey and Center for Operational
Oceanographic Products and Services, as served at ${TIDAL_ORIGIN}.
They are NOAA's, and are kept here as NOAA published them. NOAA's terms of use:
${TIDAL_TERMS}
NOAA/NOS makes no warranty about their accuracy or fitness, and asks that
whatever is made with them names NOAA/NOS as its origin. NOAA's own account of
their uncertainty: ${TIDAL_UNCERTAINTY_PAGE}

Regions kept, each pinned by SHA-256:
${regions.map((r) => `  ${r.name}.zip  ${r.sha256}`).join("\n")}

This folder is a copy made by scripts/tidalData.mjs for local use. It isn't
part of the repository and is never redistributed with it.
`;
}

/** Whether `path` holds exactly the pinned file (length first, then SHA-256). */
function matchesPin(path, region) {
  return (
    existsSync(path) &&
    statSync(path).size === region.bytes &&
    sha256Of(readFileSync(path)) === region.sha256
  );
}

/**
 * The regions the store holds, by name, as its manifest records them; empty
 * when it holds none or was written in another format.
 */
export function tidalStored(directory = tidalDataDirectory()) {
  const path = join(directory, MANIFEST_FILE);
  if (!existsSync(path)) {
    return [];
  }
  try {
    const { format, regions } = JSON.parse(readFileSync(path, "utf8"));
    return format === TIDAL_FORMAT && Array.isArray(regions) ? regions : [];
  } catch {
    return [];
  }
}

/**
 * Fetches the regions asked for into the store, unless they are there and
 * match their pins. Resolves with `{ state, warning? }` and never rejects: the
 * dataset is optional, so a failed fetch is a warning that names the
 * command to retry, as the sky pack's is. `state` is `skipped` (no flag),
 * `current` (nothing to fetch) or `fetched`, or `failed`.
 *
 * @param {object} [options]
 * @param {readonly string[]} [options.argv]  setup's arguments.
 * @param {string} [options.store]  the folder; TIDAL_DATA_DIR by default.
 * @param {readonly import("./tidalRegions.mjs").TidalRegion[]} [options.regions]
 * @param {string} [options.origin]
 * @param {typeof fetch} [options.fetch]
 * @param {{ stallMs?: number; retries?: number; retryDelayMs?: number }} [options.download]
 * @param {(line: string) => void} [options.log]
 */
export async function ensureTidalData(options = {}) {
  const {
    argv = [],
    store = tidalDataDirectory(),
    regions = TIDAL_REGIONS,
    origin = TIDAL_ORIGIN,
    log = console.log,
  } = options;
  let wanted;
  try {
    wanted = tidalRequested(argv, regions);
  } catch (error) {
    const warning = `warning: ${error instanceof Error ? error.message : String(error)}`;
    log(warning);
    return { state: "failed", warning };
  }
  if (wanted === undefined) {
    log(`tidal datums: off (${TIDAL_FLAG} fetches NOAA's VDatum surfaces)`);
    return { state: "skipped" };
  }
  const chosen = regions.filter(({ name }) => wanted.includes(name));
  const held = new Set(tidalStored(store));
  let fetched = 0;
  try {
    mkdirSync(store, { recursive: true });
    for (const region of chosen) {
      const path = join(store, `${region.name}.zip`);
      if (held.has(region.name) && matchesPin(path, region)) {
        continue;
      }
      log(
        `  ${region.name}: downloading ${origin}${region.name}.zip (${(region.bytes / 1e6).toFixed(1)} MB)`,
      );
      await verifiedDownload(
        `${origin}${region.name}.zip`,
        path,
        region,
        options.fetch === undefined
          ? options.download
          : { ...options.download, fetch: options.fetch },
      );
      held.add(region.name);
      fetched += 1;
      writeManifest(store, held);
    }
    writeManifest(store, held);
    writeFileSync(
      join(store, NOTICE_FILE),
      tidalNotice(regions.filter(({ name }) => held.has(name))),
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const warning = `warning: tidal datums fetch failed (${reason}). Setup's other steps are done; retry with \`${TIDAL_COMMAND}\`, or leave them out by dropping ${TIDAL_FLAG}.`;
    log(warning);
    return { state: "failed", warning };
  }
  log(
    `tidal datums: ${chosen.length} region${chosen.length === 1 ? "" : "s"} ${fetched === 0 ? "current" : `ready, ${fetched} fetched`} (${store}). NOAA/NOS VDatum: ${TIDAL_TERMS}`,
  );
  return { state: fetched === 0 ? "current" : "fetched" };
}

function writeManifest(store, held) {
  const path = join(store, MANIFEST_FILE);
  const partial = `${path}.partial`;
  writeFileSync(
    partial,
    `${JSON.stringify({ format: TIDAL_FORMAT, regions: [...held].sort() }, null, 2)}\n`,
  );
  renameSync(partial, path);
}

/** Removes a store: for a test's own folder, never a person's. */
export function removeTidalStore(store) {
  rmSync(store, { recursive: true, force: true });
}

/** `key=value` lines of a region's `.met` file. */
function metOf(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf("=");
    if (at > 0 && !line.startsWith("#")) {
      out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  return out;
}

/**
 * The most stored regions `loadTidalSurfaces` reads with neither
 * `areaOfInterest` nor `regions`: past it, the caller narrows what is read.
 */
export const TIDAL_UNSCOPED_REGIONS = 4;

/** The surface a datum's grid file is named for. */
const FILE_OF = { MLLW: "mllw", MLW: "mlw", MHW: "mhw", MHHW: "mhhw" };

/**
 * NOAA's surfaces from the store, as the engine's `tidalSurfaces`, ready to
 * pass a frame as `tidalSurfaces`. Throws, saying to run setup with its flag,
 * when the store holds none of the regions wanted.
 *
 * Each region is read from its zip only as far as asked: `datums` (default
 * all four) and `areaOfInterest` (degrees; a region whose extent in its
 * `.met` doesn't meet it is skipped) keep the memory down, since all fifty
 * regions' grids unpack to 7.6 GB. `regions` names the ones to read
 * (default: every stored one). With neither `areaOfInterest` nor `regions`
 * and more than `TIDAL_UNSCOPED_REGIONS` stored, it throws, saying so,
 * rather than read them all. A zip that lacks a grid it needs throws,
 * naming the grid. `registry` is for tests.
 *
 * @param {object} [options]
 * @param {string} [options.directory]
 * @param {readonly string[]} [options.regions]
 * @param {readonly ("MLLW" | "MLW" | "MHW" | "MHHW")[]} [options.datums]
 * @param {{ west: number; south: number; east: number; north: number }} [options.areaOfInterest]
 * @param {readonly import("./tidalRegions.mjs").TidalRegion[]} [options.registry]
 */
export function loadTidalSurfaces(options = {}) {
  const {
    directory = tidalDataDirectory(),
    datums = ["MLLW", "MLW", "MHW", "MHHW"],
    areaOfInterest,
    registry = TIDAL_REGIONS,
  } = options;
  const stored = tidalStored(directory);
  const names = (options.regions ?? stored).filter((name) => stored.includes(name));
  if (names.length === 0) {
    throw new Error(
      `NOAA's VDatum tidal surfaces aren't in ${directory}: unavailable, run setup with its flag (\`${TIDAL_COMMAND}\`)`,
    );
  }
  if (
    options.regions === undefined &&
    areaOfInterest === undefined &&
    names.length > TIDAL_UNSCOPED_REGIONS
  ) {
    throw new Error(
      `loadTidalSurfaces: ${names.length} VDatum regions are stored, and reading them all unpacks every one's grids (a region's take about 60 MB to 1.5 GB; all fifty, about 7.6 GB). Pass areaOfInterest or regions to read the ones you need.`,
    );
  }
  const loaded = [];
  for (const name of names) {
    const region = registry.find((r) => r.name === name);
    if (region === undefined) {
      throw new Error(`${name} isn't a pinned VDatum region`);
    }
    const path = join(directory, `${name}.zip`);
    if (!matchesPin(path, region)) {
      throw new Error(
        `${name}.zip in ${directory} doesn't match its pin (length ${region.bytes}, SHA-256 ${region.sha256}); delete it and run \`${TIDAL_COMMAND}\``,
      );
    }
    const zip = readFileSync(path);
    const metFile = `${name}/${name}.met`;
    const met = metOf(membersOf(zip, [metFile], name).get(metFile).toString("utf8"));
    if (areaOfInterest !== undefined && !metMeets(met, areaOfInterest)) {
      continue;
    }
    const wantedFiles = [
      `${name}/${name}_tss.gtx`,
      ...datums.map((d) => `${name}/${name}_${FILE_OF[d]}.gtx`),
    ];
    const members = membersOf(zip, wantedFiles, name);
    loaded.push({
      name,
      sigma: region.mcuCm / 100,
      ...(region.note !== undefined && { note: region.note }),
      tss: parseGtx(members.get(wantedFiles[0])),
      datums: Object.fromEntries(
        datums.map((d, i) => [d, parseGtx(members.get(wantedFiles[i + 1]))]),
      ),
    });
  }
  if (loaded.length === 0) {
    throw new Error(
      `none of the stored VDatum regions meets the area of interest (${names.length} stored)`,
    );
  }
  return tidalSurfaces(loaded);
}

/**
 * A region's zip members, every one of `files` present, or an error naming
 * the zip and what is wrong with it (`unzipMembers` names a missing member):
 * a grid the zip lacks is named, never read as undefined.
 */
function membersOf(zip, files, name) {
  let members;
  try {
    members = unzipMembers(zip, files);
  } catch (error) {
    throw new Error(`${name}.zip: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  const missing = files.find((file) => !members.has(file));
  if (missing !== undefined) {
    throw new Error(`${name}.zip: zip: no member ${missing}`);
  }
  return members;
}

/** Whether a region's `.met` extent (east longitude 0 to 360) meets a box in degrees. */
function metMeets(met, area) {
  const minlat = Number(met.minlat);
  const maxlat = Number(met.maxlat);
  const minlon = Number(met.minlon);
  const maxlon = Number(met.maxlon);
  if (![minlat, maxlat, minlon, maxlon].every(Number.isFinite)) {
    return true;
  }
  if (area.north < minlat || area.south > maxlat) {
    return false;
  }
  const width = area.east >= area.west ? area.east - area.west : area.east + 360 - area.west;
  return [-360, 0, 360].some(
    (turn) => area.west + turn + width >= minlon && area.west + turn <= maxlon,
  );
}
