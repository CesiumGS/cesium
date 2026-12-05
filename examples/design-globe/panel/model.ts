// What the design globe's panel and HUD render (plan 4b Task 18), built by
// main.ts from the page's state (page.ts) and the loaded frames; the panel
// only reads it and calls `PanelActions`. Every string here is final copy:
// units and datums named, numbers stated once.
import type { ChecksView } from "../checksView.ts";
import type { SlotView } from "../ionSlot.ts";
import type { LoadItem, Placement } from "../page.ts";
import type { TourAction, TourCardView } from "../tour.ts";

/** A site's frame as PROJ resolved it: "every country, done right". */
export interface SiteFrameView {
  /** The horizontal CRS's name ("NAD83(2011) / California zone 3 (ftUS)"). */
  readonly horizontal: string;
  /** The height system ("NAVD88 height (ftUS)"), when the CRS has one. */
  readonly vertical?: string;
  /** The design units, as PROJ names them, and their symbol. */
  readonly units: string;
  /** The operation's stated accuracy, or why it states none. */
  readonly accuracy: string;
  /** Grid credits, from the pinned licenses list. */
  readonly credits: readonly string[];
  /** A fallback that applies, and what it costs. */
  readonly fallback?: string;
  /** The combined scale factor at the anchor, in words (siteFacts `scaleText`). */
  readonly scale?: string;
  /** A site grid's origin, rotation and scale, in words. */
  readonly siteGrid?: string;
  /** The rigid error's three parts at the edge, as numbers (siteFacts `partsText`). */
  readonly parts?: string;
}

/** One line of the story, from the site's own geometry. */
export interface SiteStory {
  /** "50.0 km long", "73 m across". */
  readonly extent: string;
  /** The rigid error at the model's farthest point from its anchor. */
  readonly edgeError: string;
  /** ", mostly the scale factor rigid ignores", or empty. */
  readonly cause: string;
  readonly acceptable: boolean;
  readonly verdict: string;
}

export interface SiteView {
  readonly id: string;
  readonly name: string;
  readonly place: string;
  /** "EPSG:6420+6360 · NAVD88 via GEOID18": its codes and geoid models. */
  readonly summary: string;
  /** The ladder row's second line: its extent and rigid's error at its edge, or its codes until those are known. */
  readonly row: string;
  readonly selected: boolean;
  /** The site's tiles or frame are loading (fly-to waits). */
  readonly busy: boolean;
  /** The placements it has: both, or rigid alone until the ladder. */
  readonly paired: boolean;
  /** A fallback badge ("EGM96 fallback"). */
  readonly fallback?: string;
  /** Once its frame loads. */
  readonly frame?: SiteFrameView;
  readonly story?: SiteStory;
}

/** The rigid error along the corridor, for the sag chart. */
export interface SagView {
  /** Station (design units) and error (meters), every 1,000 ft. */
  readonly points: readonly (readonly [number, number])[];
  readonly anchorStation: number;
  readonly startStation: number;
  readonly endStation: number;
  /** The largest error and where. */
  readonly max: number;
  readonly maxStation: number;
  /** One sentence under the chart. */
  readonly caption: string;
}

/** One coordinate in the cursor card: "E", "6,082,345.12", "ftUS". */
export interface CoordinateRow {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
}

/** A block of the cursor card: what the coordinates are in, and the rows. */
export interface CoordinateBlock {
  /** "Design, EPSG:6420+6360", "Globe, WGS 84". */
  readonly title: string;
  /** "NAVD88 height (ftUS)", "Ellipsoidal height". */
  readonly note?: string;
  readonly rows: readonly CoordinateRow[];
}

/** The cursor's readout in the HUD (feedback F12): a compact card. */
export interface CursorView {
  /** One sentence: the error here, or why there are no design coordinates. */
  readonly text: string;
  /** Design coordinates at the cursor, in the CRS's own units. */
  readonly coordinates?: string;
  /** The design coordinates, as the card lays them out. */
  readonly design?: CoordinateBlock;
  /** Where the globe draws the point: latitude, longitude, ellipsoidal height. */
  readonly globe?: CoordinateBlock;
  /** The pointer is under the card's corner: the card steps to the left. */
  readonly aside?: boolean;
  /** The pick's tolerance, "pick ±0.12 m (one pixel)". */
  readonly tolerance?: string;
  /** No design answer here (moving, exaggerated): drawn quieter. */
  readonly muted: boolean;
  /** The convergence compass at the picked point, when its toggle is on. */
  readonly compass?: CompassView;
}

/** Grid north against true north at the cursor (compass.ts). */
export interface CompassView {
  /** The picked point, CSS pixels over the view. */
  readonly x: number;
  readonly y: number;
  /** The view's size, CSS pixels (the compass turns away from its edges). */
  readonly width: number;
  readonly height: number;
  /** The needles' screen angles, degrees clockwise from up; absent end-on. */
  readonly trueNorth?: number;
  readonly gridNorth?: number;
  /** "Grid north is 0.878° west of true north (convergence −0°52′39.1″)". */
  readonly text: string;
  /** "Grid north 0.878° W", the compass's own label. */
  readonly short: string;
}

export interface LegendView {
  readonly solid: Placement;
  /** "Reprojected through EPSG:6420+6360" / "Rigid at station 920+21". */
  readonly solidText: string;
  readonly ghostText?: string;
  /** The whiskers' range, when drawn: "0 m" to "31.6 m". */
  readonly whiskers?: { readonly min: string; readonly max: string };
  /** The anchor ring is drawn (the corridor). */
  readonly anchor: boolean;
  readonly exaggeration: number;
  /** The error ribbon's range, when it is drawn. */
  readonly ribbon?: { readonly min: string; readonly max: string };
}

/** The viewer toggles (DESIGN.md "Visuals in the viewer"), off by default. */
export interface ViewToggles {
  readonly compass: boolean;
  readonly ribbon: boolean;
  /** The ribbon can be drawn: the corridor's placements are in. */
  readonly ribbonReady: boolean;
  /** "See underground": the ground around the corridor translucent. */
  readonly underground: boolean;
  /** Why it can't apply now, when it can't. */
  readonly undergroundNote?: string;
}

export interface PanelModel {
  readonly loading: readonly LoadItem[];
  readonly mode: Placement;
  /** Between placements now. */
  readonly morphing: boolean;
  readonly ghost: boolean;
  readonly exaggerate: boolean;
  readonly exaggeration: number;
  /** The selected site has both placements (the switch works). */
  readonly switchable: boolean;
  /** Why the switch is off, when it is. */
  readonly switchNote?: string;
  /** Under "Fly along": where it starts, and the rigid error there. */
  readonly alongNote?: string;
  /** The selected site's tiles are in: the legend describes what's drawn. */
  readonly drawn: boolean;
  readonly sag?: SagView;
  /** "Fly along" runs (or can run). */
  readonly flyAlong: "running" | "ready" | "unavailable" | "hidden";
  readonly sites: readonly SiteView[];
  /** The ion slots that hold a model (an empty slot is hidden): CS-1746. */
  readonly slots: readonly SlotView[];
  readonly cursor: CursorView;
  readonly legend: LegendView;
  /** The checks against the generator's answers and NGS's datasheet (Task 20). */
  readonly checks?: ChecksView;
  /** The tour's card, while the tour runs. */
  readonly tour?: TourCardView;
  readonly view?: ViewToggles;
}

export interface PanelActions {
  setMode(mode: Placement): void;
  setGhost(on: boolean): void;
  setExaggerate(on: boolean): void;
  flyAlong(): void;
  stopFlight(): void;
  selectSite(id: string): void;
  /** Opens an ion slot's model: loads it if it isn't, and flies there. */
  openSlot(id: string): void;
  retry(): void;
  /** The page's link as it is now (absolute; the host builds it). */
  link(): string;
  setCompass(on: boolean): void;
  setRibbon(on: boolean): void;
  /** "See underground" on or off. */
  setUnderground(on: boolean): void;
  /** The pointer is over the HUD's right rail, or has left it. */
  holdRail(on: boolean): void;
  tour(action: TourAction): void;
  /** Measures an answer pair the page doesn't show, so its checks run. */
  measurePair(id: string): void;
}

/** What the page changes every frame, kept out of the model. */
export interface LiveValues {
  /** The camera's station while it flies along. */
  readonly station?: number;
  /** The anchor ring's label, in CSS pixels over the view, when on screen. */
  readonly anchor?: { readonly x: number; readonly y: number };
}

export interface LiveSource {
  subscribe(listener: () => void): () => void;
  get(): LiveValues;
}
