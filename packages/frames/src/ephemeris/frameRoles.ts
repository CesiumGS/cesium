// Frame data by role (plan 5a's call 10): the manifest, each role's file
// checked against its SHA-256, and the leap-second and staleness rules. A
// module of its own, light enough that each frame catalog provider pulls it
// without the other provider's parsers.
import {
  DataResourceError,
  type DataResourceProvider,
  type LoadProgress,
} from "@cesium/core";
import {
  dataErrorReason,
  dataProviderOf,
  errorNameOf,
  errorStatusOf,
  dataSourceKey,
  ownedBytes,
} from "@cesium/core/internal";
import type { EarthOrientationParameters } from "../time/eop.ts";
import { LeapSeconds } from "@cesium/time";
import { framesDataFormatProblem } from "./framesDataFormat.ts";

/** A notice about frame data, by kind, with a message for people. */
export interface FrameDataWarning {
  /**
   * `leapSecondsExpired`: the leap-second table is past its expiry, so a newly
   * announced leap second would be missed. `eopEnded`: the EOP table ends
   * before now, so later samples are degraded. `loadFailed`: a frame catalog's
   * load failed, so the reference frames in `frames` stay on their stand-ins
   * (or unavailable); the message names them and the cause.
   */
  kind: "leapSecondsExpired" | "eopEnded" | "loadFailed";
  message: string;
  /** For `loadFailed`: the reference frames that asked for the data. */
  frames?: readonly string[];
}

/** One file in a store's manifest. */
export interface ManifestEntry {
  file: string;
  role: string;
  sha256: string;
}

const SETUP_HINT =
  "run `npm run setup` (it fills the store the dev server serves at /frames-data/; FRAMES_DATA_DIR moves the store)";

/**
 * Where frame data is read from (CS-808): a store's URL (read through the
 * engine's `FetchProvider`), or a `DataResourceProvider` that serves the
 * store's files by name (`manifest.json` and the files it lists). Every
 * file is checked against its SHA-256 in the manifest, whatever serves it.
 */
export type FrameDataSource = string | DataResourceProvider;

/** A kind of frame data file in the store, by its role in `manifest.json`. */
export type FrameDataRole = "planets" | "moon" | "eop" | "leapSeconds";

/** Roles the store must have; `leapSeconds` is optional (there is a built-in table). */
const ROLES = ["planets", "moon", "eop"] as const;
type Role = FrameDataRole;

/** Options for loading frame data: cancel it, and watch each file arrive. */
export interface FrameDataLoadOptions {
  /** Aborting rejects with the signal's reason and starts no further read. */
  signal?: AbortSignal;
  onProgress?: LoadProgress;
}

/**
 * The manifest roles whose files `loadFrameData` fetches (and reports through
 * `onProgress`): the required ones and the optional leap-second table.
 */
export const FRAME_DATA_ROLES: readonly Role[] = [...ROLES, "leapSeconds"];

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/**
 * Why a read failed, in the engine's words: a status, or an error's name. A
 * provider's own message may name a URL or a key, so it stays in `cause`.
 */
const why = (cause: unknown): string => {
  if (!(cause instanceof DataResourceError)) {
    return errorNameOf(cause);
  }
  // The engine's own reason first ("no such file" for a file missing on
  // disk, EACCES, a refused name), then a whole status, else the
  // provider's refusal, whose text isn't repeated.
  const reason = dataErrorReason(cause);
  if (reason !== undefined) {
    return reason;
  }
  const status = errorStatusOf(cause);
  return status !== undefined ? `status ${status}` : "the provider refused it";
};

async function loadManifest(
  provider: DataResourceProvider,
  signal: AbortSignal | undefined,
): Promise<Map<Role, ManifestEntry>> {
  signal?.throwIfAborted();
  let bytes: Uint8Array;
  try {
    bytes = await provider.read("manifest.json", signal ? { signal } : {});
  } catch (cause) {
    if (signal?.aborted) {
      throw signal.reason;
    }
    throw new Error(
      `frames data: manifest.json could not be read (${why(cause)}); ${SETUP_HINT}`,
      { cause },
    );
  }
  let parsed: { files?: ManifestEntry[] };
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      files?: ManifestEntry[];
    };
  } catch (cause) {
    throw new Error(
      `frames data: manifest.json is not valid JSON (the store may be stale or the server may serve another page); ${SETUP_HINT}`,
      { cause },
    );
  }
  // Built in another format than this code reads: one plain sentence, not
  // whatever the first mismatched key turns into.
  const problem = framesDataFormatProblem(parsed);
  if (problem !== undefined) {
    throw new Error(problem);
  }
  const entries = new Map<Role, ManifestEntry>();
  for (const entry of parsed.files ?? []) {
    entries.set(entry.role as Role, entry);
  }
  return entries;
}

async function loadFile(
  provider: DataResourceProvider,
  entry: ManifestEntry,
  onProgress: LoadProgress | undefined,
  signal: AbortSignal | undefined,
): Promise<ArrayBuffer> {
  signal?.throwIfAborted();
  let bytes: ArrayBuffer;
  try {
    // Bytes only the engine holds, so what is hashed is what is used.
    bytes = ownedBytes(
      await provider.read(entry.file, {
        signal,
        onProgress:
          onProgress &&
          ((received, total) => onProgress(entry.file, received, total)),
      }),
    ).buffer;
  } catch (cause) {
    if (signal?.aborted) {
      throw signal.reason;
    }
    throw new Error(
      cause instanceof DataResourceError
        ? `frames data: the "${entry.role}" file manifest.json lists could not be read (${why(cause)}); re-run \`npm run setup\``
        : `frames data: reading the "${entry.role}" file failed (${why(cause)})`,
      { cause },
    );
  }
  // The manifest's hash, checked here whatever served the file. The same
  // provider serves the manifest, so this finds a corrupt or changed file,
  // not a provider that changes both: the store's pins are the store's.
  const digest = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (digest !== entry.sha256) {
    throw new Error(
      `frames data: the "${entry.role}" file does not match its SHA-256 in manifest.json (the file is corrupt or changed); re-run \`npm run setup\``,
    );
  }
  return bytes;
}

/**
 * A store's `manifest.json`, loaded (`loadFrameManifest`), so that loads of
 * different roles from one store can share it (`loadFrameRolesWith`).
 */
export interface FrameManifest {
  /** What reads the store's files. */
  readonly provider: DataResourceProvider;
  /** The store, for caches (`dataSourceKey`). */
  readonly key: string;
  readonly entries: ReadonlyMap<FrameDataRole, Readonly<ManifestEntry>>;
}

/** The store's manifest; `signal` cancels the read. */
export async function loadFrameManifest(
  source: FrameDataSource,
  signal?: AbortSignal,
): Promise<FrameManifest> {
  const provider = dataProviderOf(source);
  return {
    provider,
    key: dataSourceKey(source),
    entries: await loadManifest(provider, signal),
  };
}

/** `promise`, or `signal`'s reason as soon as it aborts. */
function unlessAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (!signal) {
    return promise;
  }
  // The promise is its loader's to report. Handle it before the abort check
  // can throw: a signal already aborted ends this wait, yet the load (the
  // manifest read of `loadFrameRoles`) has started and rejects on its own,
  // with nobody left to hear it (CS-743).
  promise.catch(() => {});
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/**
 * Load only the asked roles' files that `npm run setup` wrote, from
 * `source` (a store's URL, or a `DataResourceProvider`): read
 * `manifest.json` once, then those files in parallel, each checked against
 * its SHA-256 whatever serves it. Rejects with a message saying to run setup
 * when the store is missing or incomplete, or lacks an asked role. A role
 * the manifest lacks and that is `leapSeconds` is left out of the result
 * (there is a built-in table).
 *
 * `options.signal` cancels the load: it rejects with the signal's reason and no
 * further read starts. `options.onProgress` is called as each file arrives.
 */
export async function loadFrameRoles(
  source: FrameDataSource,
  roles: readonly FrameDataRole[],
  options: FrameDataLoadOptions = {},
): Promise<Partial<Record<FrameDataRole, ArrayBuffer>>> {
  return loadFrameRolesWith(
    loadFrameManifest(source, options.signal),
    roles,
    options,
  );
}

/**
 * `loadFrameRoles` over a manifest already loading (`loadFrameManifest`),
 * so that loads of other roles from the same store fetch it once (CS-706).
 * `options.signal` rejects the wait for the manifest too; the manifest's own
 * fetch is its loader's to cancel.
 */
export async function loadFrameRolesWith(
  manifestLoad: Promise<FrameManifest>,
  roles: readonly FrameDataRole[],
  options: FrameDataLoadOptions = {},
): Promise<Partial<Record<FrameDataRole, ArrayBuffer>>> {
  const { signal, onProgress } = options;
  const { provider, entries: manifest } = await unlessAborted(
    manifestLoad,
    signal,
  );
  const wanted = [...new Set(roles)];
  const entries = wanted.flatMap((role) => {
    const entry = manifest.get(role);
    if (!entry && role !== "leapSeconds") {
      throw new Error(
        `frames data: manifest.json has no "${role}" entry; ${SETUP_HINT}`,
      );
    }
    return entry ? [[role, entry] as const] : [];
  });
  // The first role to fail aborts the others' downloads.
  const failed = new AbortController();
  const linked = signal
    ? AbortSignal.any([signal, failed.signal])
    : failed.signal;
  let loaded: ArrayBuffer[];
  try {
    loaded = await Promise.all(
      entries.map(([, entry]) => loadFile(provider, entry, onProgress, linked)),
    );
  } catch (error) {
    failed.abort(error);
    throw error;
  }
  const out: Partial<Record<FrameDataRole, ArrayBuffer>> = {};
  entries.forEach(([role], i) => {
    out[role] = loaded[i]!;
  });
  return out;
}

/**
 * The leap-second table from the store's `Leap_Second.dat` bytes when it
 * expires after the built-in table (`LeapSeconds.builtIn()`, NAIF
 * naif0012.tls); otherwise, or with no bytes, the built-in table.
 */
export function leapSecondsFrom(bytes: ArrayBuffer | undefined): LeapSeconds {
  const builtIn = LeapSeconds.builtIn();
  const stored = bytes
    ? LeapSeconds.fromIers(new TextDecoder().decode(bytes))
    : undefined;
  return stored && stored.expires > builtIn.expires ? stored : builtIn;
}

/**
 * The staleness notices at `now`: the leap-second table is past its expiry,
 * or the EOP table ends before now so its samples are degraded. Empty when
 * both are current.
 */
export function stalenessWarnings(
  leapSeconds: LeapSeconds,
  eop: EarthOrientationParameters,
  now: number,
): FrameDataWarning[] {
  const warnings: FrameDataWarning[] = [];
  if (leapSeconds.isExpired(now)) {
    warnings.push({
      kind: "leapSecondsExpired",
      message: `frames data: the leap-second table expired on ${new Date(leapSeconds.expires).toISOString().slice(0, 10)}; UTC conversions after a newly announced leap second would be off by a second. Re-run \`npm run setup\` to refresh it.`,
    });
  }
  if (eop.last < now) {
    warnings.push({
      kind: "eopEnded",
      message: `frames data: the Earth orientation table ends on ${new Date(eop.last).toISOString().slice(0, 10)}, before now; later instants use degraded samples. Re-run \`npm run setup\` to refresh it.`,
    });
  }
  return warnings;
}
