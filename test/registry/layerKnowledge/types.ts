/** One move for the review: where the layer names what it may not, and what mends it. */
export interface Breach {
  readonly layer: string;
  /** Each file, and the names it takes from the layer's blind side. */
  readonly leaks: Readonly<Record<string, readonly string[]>>;
  /** The proposed move. */
  readonly move: string;
  /** What the move breaks. */
  readonly breaks: string;
}

/** A folder of the core that is not a layer of the table, and why. */
export interface Outside {
  /** The folder's name under `packages/core/src`. */
  readonly folder: string;
  readonly why: string;
}
