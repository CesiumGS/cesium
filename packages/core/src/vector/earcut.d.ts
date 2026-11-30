// earcut 3.0.2 (ISC) ships no types: the one call fills.ts makes.
declare module "earcut" {
  /**
   * Triangulates a polygon with holes: `data` is the vertices' flat
   * coordinates (`dim` each), `holeIndices` the first vertex of each hole.
   * Returns triangle vertex indices, three a triangle.
   */
  export default function earcut(
    data: ArrayLike<number>,
    holeIndices?: ArrayLike<number> | null,
    dim?: number,
  ): number[];
}
