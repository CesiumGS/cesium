/**
 * Plain row data that a content source writes and a render feature reads
 * (CS-848): the source seam's types (source/types.ts re-exports them), in a
 * module that both the content and the renderer tiers may import, so neither
 * reaches the other for them.
 */
/**
 * What a source names one piece of its content by: a tile's content URI, a
 * feature page, an image's tile address. Unique within the source.
 * @experimental
 */
export type ContentKey = string;

/**
 * One credit a piece of content needs shown (ion's `Attribution` has this shape).
 * @experimental
 */
export interface Credit {
  readonly html: string;
  /** False or absent: shown on screen; true: may be listed behind a toggle. */
  readonly collapsible?: boolean;
}

/** @experimental */
export type CreditList = readonly Credit[];

/**
 * A numeric or string column of rows.
 * @experimental
 */
export type PropertyColumn =
  | Float64Array
  | Float32Array
  | Int32Array
  | Uint32Array
  | Uint16Array
  | Uint8Array
  | readonly (string | null)[];

/**
 * How rows name the features in them, for their feature IDs (`FeatureId`,
 * CS-815). Each row gets one: from its `names` entry (the source's own key:
 * a primary key, a GeoJSON `id`), the same at every level and wherever the
 * content is placed, or else from the batch's key and its index. A writable
 * source names every row (CS-831's S7): change sets name a feature by that
 * key (`ChangeOp.key`).
 * @experimental
 */
export interface RowIdentity {
  readonly names?: readonly (string | undefined)[];
}

/**
 * Rows for a registered render feature (Gaussian splats): plain data its
 * renderer half reads.
 * @experimental
 */
export interface CustomRows extends RowIdentity {
  readonly key: ContentKey;
  readonly count: number;
  readonly columns: Readonly<Record<string, PropertyColumn>>;
  readonly credits?: CreditList;
}
