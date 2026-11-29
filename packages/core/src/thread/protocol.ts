// The protocol table of the worker-mode façade, in two parts
// (docs/superpowers/plans/2026-11-13-worker-facade.md, section 1).
//
// 1. The thread kind of every exported name in `api/surface.txt` ("Exported
//    names by entry point"). The encoder, the decoder and the parity test read
//    this table, and `test/threadProtocol.test.ts` compares it with the surface
//    map, so a new export can't skip the classification.
// 2. The kind of every public member of the engine names that are classes or
//    interfaces ("Members of the engine types, by kind"). The surface map
//    lists exports, not members, so `scripts/surfaceMap.mjs`'s `memberRows`
//    lists them with the TypeScript checker, and the same test compares that
//    list with this table. A new member of an engine type, or one that is gone,
//    fails it by name.
//
// The rows are fragments, in `test/registry/threadProtocol/` (CS-1496): this
// file holds the kinds, the row types and the checks, which take the rows as
// arguments. A branch that adds an export or a member adds a fragment of its
// own and edits no shared table, so sibling branches merge in either order.
// Nothing reads the rows at run time yet; when the façade's encoder does, a
// build step assembles the fragments into a module that ships with the core.
//
// No count is pinned anywhere: a change that adds or removes an export or a
// member adds or removes one name here. `checkProtocol` finds a name with no
// kind (unclassified), a name the code no longer has (stale), a name listed
// twice (duplicated) and a kind the declaration can't have (misclassified).
//
// There are three kinds of exported name:
//
// - `type`: an interface or type alias that carries data or describes a shape.
//   It crosses as data and needs nothing from the façade.
// - `local`: pure functions, constants and value classes with no engine state
//   (math, the frames, time and projection computations, builders of plain
//   data). They run on the page in both modes.
// - `engine`: touches engine state. It is a live engine object (`Engine`,
//   `World`, `View`, `Tileset3D`, a controller), a function that takes, holds
//   or returns one, or, among the interfaces and type aliases, an object the
//   engine owns or calls with its own state (a service, a GPU object, a
//   scheduler). The façade gives each a page-side shape.
//
// A name is classified by what it touches, not by its declaration, so a few
// interfaces are `engine` (the core has 20 of them) and no class is `type`.
//
// A member of an engine type has one of ten kinds, by what the façade does
// with it. A member is classified by its declaration and its documented use;
// a closure an argument carries is the arguments' business (the schema that
// follows this table), not a reason for a different kind.
//
// - `snapshot`: a read of a value the page mirrors (what the app wrote) or of
//   a snapshot field (what the engine computed). Zero-argument methods that
//   only read (`pixelRect()`) are snapshots too.
// - `command`: a call with no reply, sent as an ordered message.
// - `handle`: a call that makes something and returns a handle the page names
//   itself (an `add...`, a `create...`, an index into a table).
// - `query`: the answer is a promise, a promise property included.
// - `event`: a notification delivered on the page after the tick (a listener
//   registration, an emitter).
// - `sync-read`: a read that takes arguments and can't be a snapshot (a
//   lookup by handle, a computation against engine state); the page's mirror
//   answers it, or it needs section 2.2's answer.
// - `mutation`: written in place by the app (a setter, a field the app
//   assigns, an object whose contents it changes, such as `Camera.position`),
//   so a write sends a command.
// - `callback`: a function or an object the app supplies that the engine
//   calls inside the tick (`Engine.onTick`, `FrameResolver.resolve`, the
//   members of an interface the engine calls), or a member that registers one.
// - `dom`: bound to the page's DOM (a canvas, an element, a controller's
//   input handling); it stays on the page.
// - `cannot-cross`: can't cross as it stands: it holds or takes a GPU object
//   or the render context, or it is an engine internal the package exports
//   today (tagged `@internal`, or the tile graph's links). These move to an
//   advanced, main-thread-only entry or become a module (CS-107).
//
// Where a member's kind is a call the plan doesn't settle, the rule above
// decides: an engine-written counter or flag the app only reads is a
// `snapshot` even when its declaration is writable; `GpuDevice` is wholly
// `cannot-cross` (a device can't cross threads) while `Capabilities`, plain
// data the device reports, is `snapshot`. The opcode, argument schema and
// transfer list of each member come after this table.

/** The three thread kinds of an exported name. */
export type ThreadKind = "type" | "local" | "engine";

/** Every thread kind, in the table's order. */
export const THREAD_KINDS: readonly ThreadKind[] = ["type", "local", "engine"];

/** An entry's names by kind, each list written as space-separated names. */
export type NameTable = Partial<Record<ThreadKind, string>>;

/**
 * Names by entry point (the key is the entry in `api/surface.txt`: `.` is the
 * core) and thread kind, one list per kind. Names of a namespace are written
 * as the surface map writes them (`vec3.add`). The rows are not in this file:
 * they live in fragments, `test/registry/threadProtocol/names/`.
 */
export type NameFragment = Record<string, NameTable>;

/** The ten kinds of a member of an engine type. */
export type MemberKind =
  | "snapshot"
  | "mutation"
  | "command"
  | "handle"
  | "query"
  | "event"
  | "sync-read"
  | "callback"
  | "dom"
  | "cannot-cross";

/** Every member kind, in the table's order. */
export const MEMBER_KINDS: readonly MemberKind[] = [
  "snapshot",
  "mutation",
  "command",
  "handle",
  "query",
  "event",
  "sync-read",
  "callback",
  "dom",
  "cannot-cross",
];

/** An owner's members by kind, each list written as space-separated names. */
export type MemberTable = Partial<Record<MemberKind, string>>;

/**
 * The members of the engine names that are classes or interfaces, by entry
 * point, owner and member kind. A static member of a class is written
 * `static.name`. The list is the TypeScript checker's own: the instance
 * members (own and inherited) and the statics that aren't private or
 * protected. The rows are not in this file: they live in fragments,
 * `test/registry/threadProtocol/members/`.
 */
export type MemberFragment = Record<string, Record<string, MemberTable>>;

/** One row of the protocol table. */
export interface ProtocolRow {
  readonly entry: string;
  readonly name: string;
  readonly kind: ThreadKind;
}

/** A row of `api/surface.txt`: what the check needs of it. */
export interface SurfaceRow {
  readonly entry: string;
  readonly name: string;
  /** The declaration kind in the surface map (`class`, `interface`...). */
  readonly kind: string;
}

/** What `checkProtocol` found wrong, each as a sentence naming the row. */
export interface ProtocolProblems {
  /** Exports in the surface map with no kind. */
  readonly unclassified: string[];
  /** Names in the table that the surface map no longer exports. */
  readonly stale: string[];
  /** Names the table lists under more than one kind, or twice. */
  readonly duplicated: string[];
  /** Names classified `type` that are not an interface or a type alias. */
  readonly misclassified: string[];
}

const split = (list: string | undefined): string[] =>
  list === undefined ? [] : list.split(/\s+/).filter((n) => n.length > 0);

/**
 * The table's rows, one per name, in the order the fragments list them. A name
 * two fragments list shows up twice, and `checkProtocol` reports it.
 */
export function protocolRows(
  fragments: readonly NameFragment[],
): ProtocolRow[] {
  const rows: ProtocolRow[] = [];
  for (const table of fragments) {
    for (const [entry, kinds] of Object.entries(table)) {
      for (const kind of THREAD_KINDS) {
        for (const name of split(kinds[kind])) {
          rows.push({ entry, name, kind });
        }
      }
    }
  }
  return rows;
}

const key = (entry: string, name: string) => `${entry}\t${name}`;

/** A lookup of the kind of `name` in `entry`, or `undefined` when the rows have none. */
export function threadKindLookup(
  rows: readonly ProtocolRow[],
): (entry: string, name: string) => ThreadKind | undefined {
  const kinds = new Map<string, ThreadKind>(
    rows.map((row) => [key(row.entry, row.name), row.kind]),
  );
  return (entry, name) => kinds.get(key(entry, name));
}

/** One row of the member table. */
export interface MemberRow {
  readonly entry: string;
  readonly owner: string;
  readonly name: string;
  readonly kind: MemberKind;
}

/** A public member found in the code: what the check needs of it. */
export interface MemberSurfaceRow {
  readonly entry: string;
  readonly owner: string;
  readonly name: string;
  /** A method, or a property whose type is a function. */
  readonly callable: boolean;
}

/** The member table's rows, one per member, in the order the fragments list them. */
export function memberRows(fragments: readonly MemberFragment[]): MemberRow[] {
  const rows: MemberRow[] = [];
  for (const table of fragments) {
    for (const [entry, owners] of Object.entries(table)) {
      for (const [owner, kinds] of Object.entries(owners)) {
        for (const kind of MEMBER_KINDS) {
          for (const name of split(kinds[kind])) {
            rows.push({ entry, owner, name, kind });
          }
        }
      }
    }
  }
  return rows;
}

const memberKey = (entry: string, owner: string, name: string) =>
  `${entry}\t${owner}.${name}`;

/** A lookup of the kind of a member of an engine type, or `undefined` without one. */
export function memberKindLookup(
  rows: readonly MemberRow[],
): (entry: string, owner: string, name: string) => MemberKind | undefined {
  const kinds = new Map<string, MemberKind>(
    rows.map((row) => [memberKey(row.entry, row.owner, row.name), row.kind]),
  );
  return (entry, owner, name) => kinds.get(memberKey(entry, owner, name));
}

/**
 * The owners of the member table in the surface map: the exports that are
 * classes or interfaces and have the `engine` kind. The code's member list
 * (`memberRows` of `scripts/surfaceMap.mjs`) is made for these.
 */
export function engineOwners(
  surface: readonly SurfaceRow[],
  rows: readonly ProtocolRow[],
): { entry: string; name: string }[] {
  const engine = new Set(
    rows
      .filter((row) => row.kind === "engine")
      .map((row) => key(row.entry, row.name)),
  );
  return surface
    .filter((row) => {
      const declared = row.kind.split("+");
      return (
        engine.has(key(row.entry, row.name)) &&
        (declared.includes("class") || declared.includes("interface"))
      );
    })
    .map(({ entry, name }) => ({ entry, name }));
}

/** The members the code has, and the member table to compare them with. */
export interface MemberCheck {
  readonly actual: readonly MemberSurfaceRow[];
  readonly rows: readonly MemberRow[];
}

/** Kinds whose member has to be callable. */
const CALLABLE_KINDS: readonly MemberKind[] = [
  "command",
  "handle",
  "sync-read",
];

/**
 * Compares the table with the surface map's rows. Every row needs exactly one
 * kind, nothing in the table may be missing from the surface map, and a name
 * the surface map declares as a class, function, constant, enum or namespace
 * is never a `type`. With `members` it does the same for the members of the
 * engine types: each member the code has needs exactly one kind, the table may
 * not name a member the code doesn't have, and a `command`, `handle` or
 * `sync-read` has to be callable.
 */
export function checkProtocol(
  surface: readonly SurfaceRow[],
  rows: readonly ProtocolRow[],
  members?: MemberCheck,
): ProtocolProblems {
  const listed = new Map<string, ThreadKind[]>();
  for (const row of rows) {
    const k = key(row.entry, row.name);
    listed.set(k, [...(listed.get(k) ?? []), row.kind]);
  }
  const unclassified: string[] = [];
  const misclassified: string[] = [];
  const seen = new Set<string>();
  for (const row of surface) {
    const k = key(row.entry, row.name);
    seen.add(k);
    const kind = listed.get(k)?.[0];
    const label = `${row.entry === "." ? "" : `${row.entry}:`}${row.name}`;
    if (kind === undefined) {
      unclassified.push(`${label} has no thread kind`);
    } else if (
      kind === "type" &&
      row.kind !== "interface" &&
      row.kind !== "type"
    ) {
      misclassified.push(`${label} is a ${row.kind}, not a type`);
    }
  }
  const stale = [...listed.keys()]
    .filter((k) => !seen.has(k))
    .map((k) => `${k.replace("\t", " ")} is not in the surface map`);
  const duplicated = [...listed]
    .filter(([, list]) => list.length > 1)
    .map(
      ([k, list]) =>
        `${k.replace("\t", " ")} is listed ${list.length} times (${list.join(", ")})`,
    );
  if (members !== undefined) {
    const found = checkMembers(members.actual, members.rows);
    unclassified.push(...found.unclassified);
    stale.push(...found.stale);
    duplicated.push(...found.duplicated);
    misclassified.push(...found.misclassified);
  }
  return { unclassified, stale, duplicated, misclassified };
}

function checkMembers(
  actual: readonly MemberSurfaceRow[],
  rows: readonly MemberRow[],
): ProtocolProblems {
  const listed = new Map<string, MemberKind[]>();
  for (const row of rows) {
    const k = memberKey(row.entry, row.owner, row.name);
    listed.set(k, [...(listed.get(k) ?? []), row.kind]);
  }
  const unclassified: string[] = [];
  const misclassified: string[] = [];
  const seen = new Set<string>();
  for (const member of actual) {
    const k = memberKey(member.entry, member.owner, member.name);
    seen.add(k);
    const kind = listed.get(k)?.[0];
    const label = `${member.entry === "." ? "" : `${member.entry}:`}${member.owner}.${member.name}`;
    if (kind === undefined) {
      unclassified.push(`${label} has no thread kind`);
    } else if (CALLABLE_KINDS.includes(kind) && !member.callable) {
      misclassified.push(`${label} can't be called, so it is not a ${kind}`);
    }
  }
  const stale = [...listed.keys()]
    .filter((k) => !seen.has(k))
    .map((k) => `${k.replace("\t", " ")} is not a public member`);
  const duplicated = [...listed]
    .filter(([, list]) => list.length > 1)
    .map(
      ([k, list]) =>
        `${k.replace("\t", " ")} is listed ${list.length} times (${list.join(", ")})`,
    );
  return { unclassified, stale, duplicated, misclassified };
}
