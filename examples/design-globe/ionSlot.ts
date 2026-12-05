// The design globe's first ion slot (CS-1746): the Metrostation iModel,
// loaded by the host through its Sandcastle share key (`ExampleITwin`; the
// page never holds the key). This module is the slot's logic, kept out of
// main.ts: what the slot says about itself (`slotFacts`, each fact with the
// place it was read), what it says when a load fails (`failureText`: the
// reason named, never a blank), and the controller that loads it and keeps
// its state (`createIonSlot`).
//
// The page supplies no frame for the slot. ion and the iTwin Platform record
// no CRS for an export, so a fact the model's own tileset.json doesn't state
// reads "Can't tell", with where the page looked.
import type { Tileset3D } from "cesium";
import type {
  ExampleITwin,
  ExampleITwinError,
  ExampleITwinReason,
} from "../types.ts";
import type { TilesetGeoreference } from "cesium/crs";
import type { IonSlot } from "./sites.ts";

/** One thing the slot says about its model, and where that was read. */
export interface SlotFact {
  readonly label: string;
  readonly value: string;
  /** Where the page read it: a file and field, or the rule that gives it. */
  readonly source: string;
  /** The source doesn't say: `value` is "Can't tell". */
  readonly unknown: boolean;
}

/** Where a loaded tileset's own words are read (the slot's inputs). */
export interface SlotInputs {
  /** `tileset.extensions`: the top-level extensions tileset.json declares. */
  readonly extensions: Readonly<Record<string, unknown>>;
  /** Its `BENTLEY_engineering_frame` declaration, when it has one. */
  readonly georeference: TilesetGeoreference | undefined;
  /** The root tile's bounding-volume center, in degrees and meters. */
  readonly center:
    | {
        readonly latitude: number;
        readonly longitude: number;
        readonly height: number;
      }
    | undefined;
}

const CANT_TELL = "Can't tell";

/** "39.9474° N, 75.1407° W, 14.1 m above the WGS 84 ellipsoid". */
export function centerText(c: NonNullable<SlotInputs["center"]>): string {
  const lat = `${Math.abs(c.latitude).toFixed(4)}° ${c.latitude < 0 ? "S" : "N"}`;
  const lon = `${Math.abs(c.longitude).toFixed(4)}° ${c.longitude < 0 ? "W" : "E"}`;
  return `${lat}, ${lon}, ${c.height.toFixed(1)} m above the WGS 84 ellipsoid`;
}

/** The extension names a tileset.json declares, for "found no frame". */
const declaredNames = (extensions: SlotInputs["extensions"]): string => {
  const names = Object.keys(extensions);
  return names.length === 0
    ? "its tileset.json declares no extensions"
    : `its extensions are ${names.join(", ")}`;
};

/**
 * The slot's engineering frame (CRS, units, site transform) and placement
 * mode, each with its source, read from the model's own tileset.json. A
 * `BENTLEY_engineering_frame` declaration answers all four; without one the
 * tileset says only what the file format fixes (units are meters) and where
 * its root tile sits, and the CRS and the intended placement are "Can't
 * tell".
 */
export function slotFacts(inputs: SlotInputs): readonly SlotFact[] {
  const { georeference: g, extensions } = inputs;
  const at =
    inputs.center === undefined
      ? undefined
      : `Centered at ${centerText(inputs.center)}`;
  if (g === undefined) {
    return [
      {
        label: "Coordinate system",
        value: CANT_TELL,
        source: `tileset.json names no CRS: no BENTLEY_engineering_frame, EXT_geospatial_crs_source or ESRI_crs extension (${declaredNames(extensions)})`,
        unknown: true,
      },
      {
        label: "Units",
        value: "Meters",
        source:
          "The 3D Tiles and glTF formats measure length in meters, and tileset.json declares no other unit",
        unknown: false,
      },
      {
        label: "Site center",
        value: at ?? CANT_TELL,
        source:
          at === undefined
            ? "The root tile's bounding volume wasn't readable"
            : "The center of the engine's bounding sphere for root.boundingVolume in tileset.json, placed by the root tile's transform, in WGS 84. Rotation and scale: can't tell",
        unknown: at === undefined,
      },
      {
        label: "Placement",
        value: "Rigid",
        source:
          "tileset.json has one root transform and no BENTLEY_engineering_frame placement, so it is drawn as one rigid piece. Whether a reprojected placement was meant: can't tell",
        unknown: false,
      },
    ];
  }
  const sources = g.sources;
  const site = g.site;
  return [
    {
      label: "Coordinate system",
      value: crsText(g),
      source: `tileset.json, ${sources.crs}`,
      unknown: false,
    },
    {
      label: "Units",
      value: "Its CRS's own units",
      source: `The units of the CRS declared in tileset.json, ${sources.crs}`,
      unknown: false,
    },
    {
      label: site === undefined ? "Site center" : "Site transform",
      value:
        site === undefined
          ? (at ?? CANT_TELL)
          : `Origin ${site.origin.join(", ")}, rotation ${((site.rotation * 180) / Math.PI).toFixed(4)}°, scale ${site.scale}`,
      source:
        site === undefined
          ? "The declaration names no site transform; this is the center of the engine's bounding sphere for root.boundingVolume. Rotation and scale: can't tell"
          : `tileset.json, ${sources.declaration}.site`,
      unknown: site === undefined && at === undefined,
    },
    {
      label: "Placement",
      value: g.placement.mode === "rigid" ? "Rigid" : "Reprojected",
      source: `tileset.json, ${sources.declaration}.placement`,
      unknown: false,
    },
  ];
}

function crsText(g: TilesetGeoreference): string {
  const crs = g.crs;
  if (crs.format === "wkt2") {
    return `A WKT2 definition of ${crs.wkt2.length} characters`;
  }
  const vertical =
    crs.vcsWkid === undefined
      ? ""
      : `+${crs.vcsAuthority ?? crs.authority}:${crs.vcsWkid}`;
  return `${crs.authority}:${crs.wkid}${vertical}`;
}

/** The slot's state, as the panel draws it. */
export type SlotState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "loaded"; readonly facts: readonly SlotFact[] }
  | {
      readonly kind: "failed";
      /** Why, in a sentence that names the reason. */
      readonly message: string;
      /** The reason the host gave, or "tiles" for content that failed later. */
      readonly reason: ExampleITwinReason | "tiles";
    };

export interface SlotView {
  readonly id: string;
  readonly label: string;
  readonly selected: boolean;
  /** The row's second line: its state in a few words. */
  readonly row: string;
  readonly state: SlotState;
}

const REASONS: readonly string[] = [
  "no-key",
  "refused",
  "not-found",
  "no-export",
  "no-answer",
  "unavailable",
];
const isITwinError = (e: unknown): e is ExampleITwinError =>
  e instanceof Error &&
  "reason" in e &&
  typeof e.reason === "string" &&
  REASONS.includes(e.reason);

/**
 * What the slot says when its model didn't load, naming the reason. A key
 * the platform refuses after `slot.keyExpires` is said to have expired;
 * before it, only that the platform refused it (the page can't tell why).
 * `scrub` removes the ion tokens (and nothing else) from text that isn't the
 * host's own sentence; the cut to length comes after it.
 */
export function failureText(
  error: unknown,
  slot: Pick<IonSlot, "keyExpires">,
  now: number,
  scrub: (text: string) => string,
): { readonly message: string; readonly reason: ExampleITwinReason } {
  if (!isITwinError(error)) {
    const text = error instanceof Error ? error.message : String(error);
    return {
      message: `The model didn't load: ${scrub(text).slice(0, 200)}`,
      reason: "unavailable",
    };
  }
  // The holder states the day (ISO date) the key stops working. The key is
  // taken to have run out at the end of that day, UTC; the date comes from
  // the holder, not from the platform.
  const expires =
    slot.keyExpires === undefined
      ? undefined
      : Date.parse(slot.keyExpires) + 24 * 60 * 60 * 1000;
  if (error.reason === "refused") {
    const status = error.status === undefined ? "" : ` (HTTP ${error.status})`;
    if (expires !== undefined && now >= expires) {
      return {
        reason: "refused",
        message: `The share key has expired: it ran out at the end of ${slot.keyExpires} (UTC), as its holder states it, and the iTwin Platform refused it${status}. A new key is needed.`,
      };
    }
    return {
      reason: "refused",
      message: `The iTwin Platform refused the share key${status}. It may be wrong or revoked; it isn't due to expire until ${slot.keyExpires ?? "a date the page doesn't know"}.`,
    };
  }
  if (error.reason === "no-answer") {
    const due =
      expires !== undefined && now >= expires
        ? `The key may have expired: it ran out at the end of ${slot.keyExpires} (UTC), as its holder states it. `
        : `The key may be wrong or revoked (it isn't due to expire until ${slot.keyExpires ?? "a date the page doesn't know"}), or the network failed. `;
    return {
      reason: "no-answer",
      message: `The iTwin Platform gave no readable answer. ${due}A browser can't tell a refused key from a network failure, because the platform's refusals carry no CORS headers.`,
    };
  }
  return { reason: error.reason, message: scrub(error.message) };
}

export interface IonSlotDeps {
  /** The slot's id in the panel ("ion-0"). */
  readonly id: string;
  readonly slot: IonSlot;
  readonly itwin: ExampleITwin;
  /** Replaces any token in text the page shows (`ExampleContext.scrubIonText`). */
  readonly scrub: (text: string) => string;
  /** Milliseconds since the epoch; a test's clock. */
  readonly now: () => number;
  /** The slot's state or selection changed. */
  readonly changed: () => void;
  /** Flies to the loaded model. */
  readonly flyTo: (tileset: Tileset3D) => void;
  /** Takes a model that failed to draw out of the viewer. */
  readonly remove: (tileset: Tileset3D) => void;
  /** Reads what the tileset says about its frame (`slotInputs`). */
  readonly read: (tileset: Tileset3D) => SlotInputs;
  /** The page was left. */
  readonly disposed: () => boolean;
  /** Waits `ms` and calls `work` (the page's timer; a test's). */
  readonly later: (work: () => void, ms: number) => void;
}

export interface IonSlotController {
  view(selected: boolean): SlotView | undefined;
  /** Loads the model if it isn't, and flies to it. */
  open(): void;
  /** The model's tileset, once added. */
  tileset(): Tileset3D | undefined;
}

/**
 * The slot's controller. An empty slot (no iModel) has no view: the page
 * shows none. `open` loads once; after a failure it tries again, so a key
 * pasted since is read.
 */
export function createIonSlot(deps: IonSlotDeps): IonSlotController {
  const { slot } = deps;
  let state: SlotState = { kind: "idle" };
  let loaded: Tileset3D | undefined;
  let attempt = 0;

  const set = (next: SlotState) => {
    state = next;
    deps.changed();
  };

  /** Loading until the first content is in; a failed tile is the slot's failure. */
  function watch(tileset: Tileset3D, mine: number): void {
    const step = () => {
      if (deps.disposed() || mine !== attempt) {
        return;
      }
      const failed = [...tileset.warnings].filter((w) =>
        w.startsWith("content failed"),
      );
      if (failed.length > 0) {
        set({
          kind: "failed",
          reason: "tiles",
          message: `The model's tiles didn't load (${deps.scrub(failed[0]!.replace(/^content failed: /, "")).slice(0, 160)}). The export's signed link lasts about an hour, so trying again asks for a new one.`,
        });
        deps.remove(tileset);
        loaded = undefined;
        return;
      }
      if (tileset.firstContentAt !== undefined && tileset.idle) {
        set({ kind: "loaded", facts: slotFacts(deps.read(tileset)) });
        return;
      }
      deps.later(step, 250);
    };
    step();
  }

  function open(): void {
    if (slot.iModelId === undefined) {
      return;
    }
    if (loaded !== undefined) {
      deps.flyTo(loaded);
      deps.changed();
      return;
    }
    if (state.kind === "loading") {
      return;
    }
    const mine = ++attempt;
    set({ kind: "loading" });
    void deps.itwin
      .addIModel(slot.iModelId)
      .then((tileset) => {
        if (deps.disposed() || mine !== attempt) {
          return;
        }
        loaded = tileset;
        deps.flyTo(tileset);
        watch(tileset, mine);
      })
      .catch((error: unknown) => {
        if (deps.disposed() || mine !== attempt) {
          return;
        }
        const { message, reason } = failureText(
          error,
          slot,
          deps.now(),
          deps.scrub,
        );
        set({ kind: "failed", message, reason });
      });
  }

  return {
    open,
    tileset: () => loaded,
    view(selected) {
      if (slot.iModelId === undefined) {
        return undefined;
      }
      const row =
        state.kind === "idle"
          ? "iTwin iModel, through a share key"
          : state.kind === "loading"
            ? "Loading…"
            : state.kind === "loaded"
              ? "Loaded; its frame is what its tileset.json says"
              : `Didn't load: ${REASON_WORDS[state.reason]}`;
      return { id: deps.id, label: slot.label, selected, row, state };
    },
  };
}

const REASON_WORDS: Record<ExampleITwinReason | "tiles", string> = {
  "no-key": "no share key",
  refused: "key refused",
  "not-found": "iModel not found",
  "no-export": "no 3D Tiles export",
  "no-answer": "no readable answer",
  unavailable: "platform unavailable",
  tiles: "tiles failed",
};
