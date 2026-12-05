/**
 * The two files the rail's counts and the Overview's attention list read:
 * `triage.json` and `images/index.json`. Each is asked for once per cold
 * page load and shared, so a second reader, a changed list of runs or
 * StrictMode's second mount never brings the request back.
 *
 * The cache is kept fresh by invalidation, not by asking again:
 * - The Alerts view hands over the triage it saved (`setTriage`), or drops
 *   the cache (`resetTriage`) when it can't say what is on disk.
 * - The Images view drops the run list when it mounts (`resetImageRuns`),
 *   so a later Overview mount sees checks that landed since.
 * - A failed read (a throw, an error status, bad JSON) is never kept: the
 *   next read asks again. Only a 404, "nothing yet", is kept, since the
 *   invalidation above is what ends it.
 *
 * The cached record and array are read-only: readers must not change them.
 */

/** One alert's triage, as the Alerts view saves it. */
export type TriageEntry = { status?: string };

type TriageFile = Record<string, TriageEntry>;

let triage: Promise<TriageFile> | undefined;
let imageRuns: Promise<string[]> | undefined;
const triageListeners = new Set<() => void>();

/**
 * Reads one JSON file. A 404 answers `empty`; any other failure answers
 * `empty` too but calls `evict`, so the next read retries.
 */
async function readJson<T>(
  url: string,
  empty: T,
  parse: (body: unknown) => T,
  evict: () => void,
): Promise<T> {
  try {
    const res = await fetch(url);
    if (res.status === 404) {
      return empty;
    }
    if (!res.ok) {
      evict();
      return empty;
    }
    return parse(await res.json());
  } catch {
    evict();
    return empty;
  }
}

/** The triage file (cached); empty while nothing is triaged or after a failed read. */
export function loadTriage(): Promise<Readonly<TriageFile>> {
  if (!triage) {
    const mine: Promise<TriageFile> = readJson<TriageFile>(
      "/bench-results/triage.json",
      {},
      (body) => body as TriageFile,
      () => {
        if (triage === mine) {
          triage = undefined;
        }
      },
    );
    triage = mine;
  }
  return triage;
}

/** The image checks' run files, newest first (cached); empty when there are none. */
export function loadImageRuns(): Promise<readonly string[]> {
  if (!imageRuns) {
    const mine: Promise<string[]> = readJson<string[]>(
      "/bench-results/images/index.json",
      [],
      (body) => (body as { runs?: string[] }).runs ?? [],
      () => {
        if (imageRuns === mine) {
          imageRuns = undefined;
        }
      },
    );
    imageRuns = mine;
  }
  return imageRuns;
}

/** Replaces the cached triage with one the Alerts view just saved or read. */
export function setTriage(fresh: Readonly<TriageFile>): void {
  triage = Promise.resolve(fresh);
  notifyTriage();
}

/** Drops the cached triage, so the next read asks again. */
export function resetTriage(): void {
  triage = undefined;
  notifyTriage();
}

/** Drops the cached run list, so the next read asks again. */
export function resetImageRuns(): void {
  imageRuns = undefined;
}

/** Calls `listener` whenever the triage cache changes; returns the unsubscribe. */
export function onTriageChange(listener: () => void): () => void {
  triageListeners.add(listener);
  return () => {
    triageListeners.delete(listener);
  };
}

function notifyTriage(): void {
  for (const listener of triageListeners) {
    listener();
  }
}

/** Forgets both reads, so a test starts from a cold page. */
export function resetAttentionFiles(): void {
  triage = undefined;
  imageRuns = undefined;
}
