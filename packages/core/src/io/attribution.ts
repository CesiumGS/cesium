/**
 * A required attribution, as HTML: from a content source or its resolver
 * (ion's API gives them in this shape). It belongs to the content
 * (`Tileset3D.attributions`, `ImageryProvider.attributions`), so whatever
 * shows the content credits it.
 */
export interface Attribution {
  html: string;
  /** False: must be shown on screen; true: may be listed behind a toggle. */
  collapsible: boolean;
}
