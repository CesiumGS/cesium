/// <reference types="vite/client" />

/**
 * The 1.x to 2.0 comparison, by hand: plain data. The rows are in `apiMap/`,
 * in fragments that import only types and `apiSources.ts`. Names are
 * checked by test/handbookData.test.ts against 1.x's source and
 * api/surface.txt: a 2.0 name here must exist, every exported 2.0 name must
 * be in a row, and a 1.x name must exist. Each claim was checked against the
 * code on the date in DESIGN.md. In a note, `backticks` are code.
 *
 * A 2.0 name is written as it is in api/surface.txt: its name, or
 * `entry:name` outside the core entry point.
 */
export type ApiStatus =
  "same" | "renamed" | "changed" | "covered" | "absent" | "new";

/** Why a 1.x feature isn't in 2.0. */
export type ApiGap =
  /** The plan chooses not to have it. */
  | "design"
  /** Not built: a plan or spec leaves it for later, or says how it would go in. */
  | "later"
  /** Not built, and no plan or spec says what happens to it. */
  | "unknown";

export const API_GROUPS = [
  { id: "viewer", title: "Viewer and setup" },
  { id: "scene", title: "Scene and camera" },
  { id: "globe", title: "Globe and terrain" },
  { id: "imagery", title: "Imagery" },
  { id: "tiles", title: "3D Tiles and styling" },
  { id: "models", title: "Models" },
  { id: "shaders", title: "Materials and shaders" },
  { id: "light", title: "Sky, light and post-processing" },
  { id: "picking", title: "Picking and queries" },
  { id: "points", title: "Points and vector data" },
  { id: "entities", title: "Entities and data sources" },
  { id: "primitives", title: "Primitives and geometry" },
  { id: "time", title: "Time" },
  { id: "frames", title: "Reference frames and coordinates" },
  { id: "math", title: "Math" },
  { id: "widgets", title: "Widgets" },
  { id: "events", title: "Events and lifecycle" },
  { id: "network", title: "Requests and ion" },
] as const;

export type ApiGroup = (typeof API_GROUPS)[number]["id"];

export interface ApiRow {
  group: ApiGroup;
  /** 1.x names. `Name.member` checks the member against Name's source. */
  old?: readonly string[];
  /** 1.x names matching this pattern are in the row too, for a family. */
  family?: string;
  /** A few words for the family, in place of listing it. */
  familyLabel?: string;
  /** The 2.0 names the row is about. */
  next?: readonly string[];
  /** Words for the 2.0 side, where names alone wouldn't say what's true. */
  nextLabel?: string;
  /** Options, results and other names that go with them. */
  supporting?: readonly string[];
  status: ApiStatus;
  /** For "absent". */
  gap?: ApiGap;
  /** One plain sentence on what changes for someone migrating. */
  note: string;
  /** Where a plan or spec says so. */
  source?: string;
  /** Not landed: under way, so it doesn't count as true yet. */
  inFlight?: string;
  /** The task in the side-by-side snippets, by id. */
  snippet?: string;
}

/** Rows that code written against 1.x has to change for. */
export const isBreaking = (row: ApiRow) =>
  row.status !== "same" && row.status !== "new";

/**
 * The rows are fragments (CS-1496): one file per group of `apiMap/` holds the
 * rows moved here from the old single table, and a branch that adds a row
 * adds a fragment of its own, `apiMap/<item>.ts`, so two branches never edit
 * one file. A fragment's default export is a list of rows, in any groups.
 * `API_ROWS` joins them: by group, in `API_GROUPS`' order, and in a group by
 * file name and then in the fragment's own order.
 */
const FRAGMENTS = import.meta.glob<readonly ApiRow[]>("./apiMap/*.ts", {
  eager: true,
  import: "default",
});

/**
 * Refuses what is in `apiMap/` and isn't a fragment: a file that isn't a `.ts`
 * file, a subfolder's file (the glob above reads neither, so its rows would be
 * missing without a failure), and an empty or missing folder.
 */
export function checkApiFragmentFiles(allFiles: readonly string[]): void {
  // A name that starts with "." is the system's (a `.DS_Store`): the glob
  // skips it too.
  const files = allFiles.filter((file) => !/\/\.[^/]*$/.test(file));
  const stray = files.filter((file) => !/^\.\/apiMap\/[^/]+\.ts$/.test(file));
  if (stray.length > 0) {
    throw new Error(
      `apiMap/ holds ${stray.join(", ")}: a fragment is a .ts file directly in the folder`,
    );
  }
  if (files.length === 0) {
    throw new Error(
      "apiMap/ holds no fragments: the folder is missing or empty",
    );
  }
}

// Every file in the folder, by name only: not loaded, just listed for the check.
checkApiFragmentFiles(Object.keys(import.meta.glob("./apiMap/**")));

/** Joins fragments, by group in `API_GROUPS`' order, then by file name. */
export function joinApiRows(
  fragments: Readonly<Record<string, readonly ApiRow[]>>,
): ApiRow[] {
  const rows = Object.keys(fragments)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .flatMap((file) => fragments[file]!);
  const order = (row: ApiRow) =>
    API_GROUPS.findIndex((group) => group.id === row.group);
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => order(a.row) - order(b.row) || a.index - b.index)
    .map(({ row }) => row);
}

export const API_ROWS: readonly ApiRow[] = joinApiRows(FRAGMENTS);
