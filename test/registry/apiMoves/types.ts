/** A snippet that must be in a file, so the entry fails when the code under it changes. */
export interface Evidence {
  readonly file: string;
  readonly text: string;
}

/** A fact about api/surface.txt the entry relies on. */
export interface SurfaceFact {
  /** An entry as api/surface.txt writes it, or `public:` and a package name for any public entry of the package. */
  readonly entry: string;
  readonly name: string;
  readonly exported: boolean;
}

/** The files among the examples, the bench and the widgets that match `pattern`: what a move breaks. */
export interface Users {
  readonly pattern: RegExp;
  readonly files: readonly string[];
}

export interface Move {
  readonly id: string;
  readonly title: string;
  /** What is there today. */
  readonly today: string;
  /** The proposed move, for the owner to decide in the review. */
  readonly move: string;
  /** What the move breaks among the examples and the bench. */
  readonly breaks: string;
  readonly evidence: readonly Evidence[];
  readonly surface?: readonly SurfaceFact[];
  readonly users?: Users;
}

/** The three lists a move can be on. */
export type MoveList = "PROMOTE" | "DEMOTE" | "LEFT_FOR_THE_REVIEW";

/** A fragment of `moves/`: one move, and the list it is on. */
export interface MoveFragment {
  readonly list: MoveList;
  readonly move: Move;
}

/** What an application file reaches past the public API for, and the move that would mend it. */
export interface KnownReach {
  readonly names: readonly string[];
  readonly move: string;
}

/** A fragment of `reaches/`: application files by path. */
export type ReachFragment = Readonly<Record<string, KnownReach>>;

/** A fragment of `bench/`: bench files by path, each with the modules it reaches. */
export type BenchFragment = Readonly<Record<string, readonly string[]>>;

/** A fragment of `pathPairs/`: an area, and its count of public names imported by path. */
export type PathPairsFragment = Readonly<Record<string, number>>;
