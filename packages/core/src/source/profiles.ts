/**
 * Content profiles (CS-269 round 2, docs/design/content-profiles.md): a
 * Viewer's default content as data, references by role plus the resolvers
 * those references need. ion's is one (`ionProfile` in `@cesium/ion`), the
 * offline profile another (`offlineProfile` in `@cesium/ui`), and a host
 * writes its own. A profile holds no engine, no Viewer and no global
 * state, so importing one changes nothing and two Viewers on one page can
 * use two. Working names: the public API review (CS-102) names them.
 */
import type { AssetRef, AssetResolver, CreditList } from "./types.ts";

/**
 * A loader for a piece that has no source kind yet: imagery and the Moon's
 * map, until CS-555. It is called only when its piece is wanted, and is
 * replaced by a reference when its kind lands. What it resolves to is the
 * piece's own type (an `ImageryProvider`, a `MoonMap`), which its user
 * checks.
 * @experimental
 */
export type ContentLoader = (init: {
  readonly signal: AbortSignal;
}) => Promise<unknown>;

/**
 * One piece of a profile: a reference its resolvers (or the engine's)
 * resolve, or a loader.
 * @experimental
 */
export type ContentEntry = AssetRef | ContentLoader;

/**
 * A Viewer's default content: references by role, and the resolvers they
 * need. A piece left out is the profile's choice, and shows nothing.
 * @experimental
 */
export interface ContentProfile {
  /** "ion", "offline", or a host's own. */
  readonly id: string;
  /**
   * Asked before the engine's, for this profile's references and for
   * references the application adds through its Viewer
   * (`OpenOptions.resolvers`). Never added to the engine, so a shared
   * engine serves Viewers with different profiles.
   */
  readonly resolvers: readonly AssetResolver[];
  readonly globe?: {
    /** `ViewerOptions.globe: "terrain"`. Absent: the ellipsoid. */
    readonly terrain?: ContentEntry;
    /** Base imagery layers, bottom first. Absent: none. */
    readonly imagery?: readonly ContentEntry[];
  };
  /** `ViewerOptions.cityLights: true`. Absent: none. */
  readonly nightLights?: ContentEntry;
  /** The Moon's map. Absent: the map the ui package ships. */
  readonly moonMap?: ContentEntry;
  /** Notices the profile itself needs on screen, such as an evaluation token's. */
  readonly credits?: CreditList;
}
