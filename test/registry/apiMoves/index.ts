// The API review's registry rows, from the fragments in `moves/` (one move
// each), `reaches/` (known reaches, one example area each), `pathPairs/`
// (the count of public names imported by path, one area each) and `bench/`
// (the modules a bench file reaches, one file each).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { joinRecords, loadFragments } from "../fragments.ts";
import type {
  BenchFragment,
  KnownReach,
  Move,
  MoveFragment,
  PathPairsFragment,
  ReachFragment,
} from "./types.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

/** The registry's rows, read from its folder (this one, or a copy). */
export async function loadApiMoves(root = here): Promise<{
  readonly promote: readonly Move[];
  readonly demote: readonly Move[];
  readonly leftForTheReview: readonly Move[];
  readonly knownReaches: Readonly<Record<string, KnownReach>>;
  readonly pathReachPairs: Readonly<Record<string, number>>;
  readonly benchReaches: Readonly<Record<string, readonly string[]>>;
  /** A path or an area two fragments both list: one row would hide the other. */
  readonly duplicateKeys: readonly string[];
}> {
  const [moves, reaches, pairs, bench] = await Promise.all([
    loadFragments<MoveFragment>(join(root, "moves")),
    loadFragments<ReachFragment>(join(root, "reaches")),
    loadFragments<PathPairsFragment>(join(root, "pathPairs")),
    loadFragments<BenchFragment>(join(root, "bench")),
  ]);
  const lists: readonly MoveFragment["list"][] = [
    "PROMOTE",
    "DEMOTE",
    "LEFT_FOR_THE_REVIEW",
  ];
  const unknown = moves.filter((f) => !lists.includes(f.rows.list));
  if (unknown.length > 0) {
    throw new Error(
      `A move is on no list: ${unknown.map((f) => `${f.file} says ${JSON.stringify(f.rows.list)}`).join(", ")} (use ${lists.join(", ")})`,
    );
  }
  const on = (list: MoveFragment["list"]) =>
    moves.filter((f) => f.rows.list === list).map((f) => f.rows.move);
  const knownReaches = joinRecords(reaches);
  const pathReachPairs = joinRecords(pairs);
  const benchReaches = joinRecords(bench);
  return {
    promote: on("PROMOTE"),
    demote: on("DEMOTE"),
    leftForTheReview: on("LEFT_FOR_THE_REVIEW"),
    knownReaches: knownReaches.joined,
    pathReachPairs: pathReachPairs.joined,
    benchReaches: benchReaches.joined,
    duplicateKeys: [
      ...knownReaches.duplicateKeys,
      ...pathReachPairs.duplicateKeys,
      ...benchReaches.duplicateKeys,
    ],
  };
}
