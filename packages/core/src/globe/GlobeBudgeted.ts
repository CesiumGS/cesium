/**
 * `Budgeted` selection for terrain. 3D Tiles' dynamic screen-space error
 * (up to 24 pixels off distant tiles, density from the root's volume) is a
 * tileset setting; 1.x's globe lowers the SSE by its fog instead (at most
 * 2 pixels, `Fog.screenSpaceErrorFactor`), and only while fog is drawn.
 * With the tileset's, oblique views of terrain left mid-distance tiles below
 * zero SSE, drawn far too coarse (Rainier: 20 tiles at levels 0 to 12 where
 * 1.x draws 57 at levels 6 to 13).
 *
 * Tiles are expanded as they are visited (1.x QuadtreeTile children exist
 * before their parent loads): children whose availability is known can be
 * selected and requested at once. Expanded only when loaded, terrain loaded
 * one level per round trip and could not skip levels. The ellipsoid's
 * expansion has a time budget per pass (beyond it, tiles expand when they
 * load): it has every tile, so expanding all visited at once took one
 * startup frame 0.5 s and delayed a design model's first request by 0.3 s
 * (r38); its tiles are generated, so expanding ahead saves no round trips.
 * Limiting terrain the same way slowed OSM Philadelphia's settle by 0.5 s.
 *
 * Below the last level with data, a loaded tile the view wants finer is
 * upsampled (`TerrainSource.upsampleContent`) while the imagery has finer
 * levels: its children draw its mesh clipped to them, with their own
 * imagery. Without them, terrain stopped where the data does, and the
 * imagery with it: Cesium World Terrain ends at level 13 over Amsterdam's
 * polders, so Bing drew at about 12 m a texel at every range (1.x
 * upsamples there too; globe `Stepwise` keeps 1.x's parity placeholders).
 *
 * No free detail from the cache (`opportunisticRatio` 0, as for 3D Tiles):
 * finer terrain brings finer imagery, and an imagery provider's levels can
 * be different captures (Bing's level 12 on Rainier's south flank is hazy
 * and snowless where 11 and 13 are not), so a still view would look
 * different depending on where the camera had been.
 */
import {
  BudgetedSelection,
  type BudgetedOptions,
} from "../streaming/Budgeted.ts";
import type { SelectionResult, SelectionView } from "../streaming/Stepwise.ts";
import type { Tile, TileViewState } from "../streaming/Tile.ts";
import type { TerrainSource } from "./TerrainSource.ts";
import { COVER_LEVEL } from "./baseLevels.ts";
import { FOG_SSE, fog, fogDensity } from "./GlobeStepwise.ts";

/** Main-thread time per selection pass for expanding visited tiles, ms. */
const EXPAND_MS = 4;
/** Levels kept loaded whatever is in view (0 to this, inclusive): 42 small tiles. */
const BASE_LEVELS = COVER_LEVEL;

export class GlobeBudgetedSelection extends BudgetedSelection {
  protected override selectsCasters = false;
  /**
   * 1.x scene.fog.enabled: fog lowers the SSE of distant tiles. Off while
   * 2.0 draws no fog (M4): detail is only worth dropping where fog hides it.
   */
  fog = false;
  /** This pass's fog density (0 without fog). */
  private passDensity = 0;
  /** When this pass's expansion budget runs out (performance.now). */
  private expandUntil = 0;
  /** Metadata tiles this pass's views wait on, for the request list. */
  private readonly metadataWanted = new Set<Tile>();
  imageryReady?: (tile: Tile) => boolean;
  imageryRefines?: (tile: Tile) => boolean;

  constructor(
    private readonly source: TerrainSource,
    options: BudgetedOptions = {},
  ) {
    super({
      ...options,
      opportunisticRatio: options.opportunisticRatio ?? 0,
      dynamicScreenSpaceError: false,
    });
  }

  /**
   * Loaded terrain draws once it has imagery (1.x renderable): until then
   * the finer tiles or the ancestor already drawn stay, and its imagery
   * loads. Drawn untextured, a tile flashed gray while zooming out.
   */
  protected override drawable(tile: Tile, result: SelectionResult): boolean {
    if (!tile.contentAvailable) {
      return false;
    }
    if (!this.imageryReady || this.imageryReady(tile)) {
      return true;
    }
    (result.waiting ??= []).push(tile);
    return false;
  }

  /** Quadrants without data upsample from their parent while imagery refines. */
  protected override upsamplesFrom(parent: Tile): boolean {
    return this.imageryRefines?.(parent) === true;
  }

  /**
   * Not expanded yet: its children's availability is still loading. If a
   * metadata tile holds it, that tile is requested with this pass's.
   */
  protected override refinementPending(tile: Tile): boolean {
    if (tile.globe === undefined || tile.globe.expanded) {
      return false;
    }
    const metadata = this.source.metadataTile(tile);
    if (metadata) {
      this.metadataWanted.add(metadata);
    }
    return true;
  }

  /**
   * Expands the tile (its children, where availability is known) first;
   * the ellipsoid within the pass's budget. Then, below the last level with
   * data, upsamples it if the view wants it finer and the imagery has finer
   * levels.
   */
  protected override updateVisibility(
    tile: Tile,
    state: TileViewState,
    view: SelectionView,
    pass: number,
  ): void {
    if (
      tile.globe &&
      !tile.globe.expanded &&
      (!this.source.flat || performance.now() < this.expandUntil)
    ) {
      this.source.expand(tile);
    }
    super.updateVisibility(tile, state, view, pass);
    if (
      tile.globe &&
      state.visible &&
      state.sse > this.memoryAdjustedScreenSpaceError &&
      !view.occlusion?.occluded(state) &&
      this.imageryRefines?.(tile) === true
    ) {
      this.source.upsampleContent(tile);
    }
  }

  override select(
    root: Tile,
    rootGeometricError: number,
    view: SelectionView,
  ): SelectionResult {
    // No fog where the view's rays don't meet at one eye point (an
    // orthographic's): it thickens with distance from that point.
    this.passDensity = this.fog && !view.noEyePoint ? fogDensity(view) : 0;
    this.expandUntil = performance.now() + EXPAND_MS;
    this.metadataWanted.clear();
    const result = super.select(root, rootGeometricError, view);
    // The base levels stay loaded whatever is in view: the body occluder's
    // bounds under a curvilinear map rest on the meshes of the tiles above any that
    // aren't loaded (a few hundred small tiles).
    // Only for a view that has a use for it: one under a curvilinear map with occluders.
    const wanted = view.curvilinearMap !== undefined && view.occluders?.length;
    const base = (tile: Tile): void => {
      if (tile.globe === undefined || tile.globe.level >= BASE_LEVELS) {
        return;
      }
      if (!tile.globe.expanded) {
        this.source.expand(tile);
      }
      for (const child of tile.children) {
        if (
          child.state === "unloaded" &&
          child.contentUrl !== undefined &&
          !result.priority!.has(child)
        ) {
          result.requested.push(child);
          result.priority!.set(child, 0);
        }
        base(child);
      }
    };
    for (const tile of wanted ? this.source.root.children : []) {
      if (
        tile.state === "unloaded" &&
        tile.contentUrl !== undefined &&
        !result.priority!.has(tile)
      ) {
        result.requested.push(tile);
        result.priority!.set(tile, 0);
      }
      base(tile);
    }
    // Ahead of the pass's other requests: what finer terrain waits for.
    for (const tile of this.metadataWanted) {
      if (tile.state === "unloaded" && !result.priority!.has(tile)) {
        result.requested.push(tile);
        result.priority!.set(tile, 0);
      }
    }
    return result;
  }

  /** 1.x QuadtreePrimitive screenSpaceError (perspective) with fog. */
  protected override screenSpaceError(
    tile: Tile,
    view: SelectionView,
    useParentGeometricError: boolean,
    rootError: number,
  ): number {
    // The content-less root over the two level-0 tiles always refines:
    // its own error fell below the threshold from about 75,000 km, and it
    // was drawn (nothing) in their place (1.x always draws level 0).
    if (tile === this.source.root) {
      return Number.MAX_VALUE;
    }
    const sse = super.screenSpaceError(
      tile,
      view,
      useParentGeometricError,
      rootError,
    );
    if (this.passDensity === 0 || sse === 0) {
      return sse;
    }
    const distance = Math.max(tile.viewState(view.id).distance, 1e-7);
    return (
      sse - (fog(distance, this.passDensity) * FOG_SSE) / (view.pixelRatio ?? 1)
    );
  }
}
