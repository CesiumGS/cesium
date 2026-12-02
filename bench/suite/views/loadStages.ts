/**
 * What Dyno's viewer is waiting for while content loads (CS-1702): the stages
 * the progress state names, the marks each leaves on the page's clock for
 * Dyno's first-pixel measurement (`bench/suite/firstPixel.mjs`), and the
 * small pure helpers both use. No browser, no engine: a test can feed it.
 */

/**
 * The load's stages, in order. "starting" is the page's own (the engine and
 * the host are being made); the host takes over from "ion" or "tileset".
 *
 * - starting: the engine, its device and the viewer are being made;
 * - ion: asking ion where an asset is (one round trip for a public sample,
 *   asked with the evaluation token first; two for other content when the
 *   account's token is turned away and the evaluation token retries);
 * - model: a sample glTF model is loading (decode and upload);
 * - tileset: the tileset's root file is loading;
 * - tiles: the root is in and the view is framed; the first tiles are
 *   fetched, decoded and uploaded;
 * - ready: content is in the world (or the load stopped);
 * - closer: the content loaded but the view, as framed, asks for none of
 *   it: it draws when the reader moves closer. The page says so.
 */
export type LoadStage =
  "starting" | "ion" | "model" | "tileset" | "tiles" | "ready" | "closer";

/** The marks Dyno's viewer leaves on the page's clock (`performance.mark`). */
export const MARK = {
  /** The engine is being asked for (before `Viewer.create`). */
  engineStart: "dyno:engine-start",
  /** The engine, its viewer and the host are made. */
  hostReady: "dyno:host-ready",
  /** A load began. */
  loadStart: "dyno:load-start",
  /** The tileset's root file is in (`Tileset3D.createdAt`). */
  tilesetRoot: "dyno:tileset-root",
  /** The view is framed on the content. */
  framed: "dyno:framed",
  /**
   * The first content is in the world: a tile uploaded
   * (`Tileset3D.firstContentAt`), or the model placed. Its detail holds the
   * tile pipeline's stages for the first tiles (`FirstContentDetail`).
   */
  firstContent: "dyno:first-content",
  /**
   * The engine's later compile round started (`Engine.laterRoundStarted`,
   * CS-1720), at the engine's own time; its detail says what started it:
   * `{ trigger: "workers" | "bound" }`.
   */
  laterRound: "dyno:later-round",
  /** A stage began: `dyno:stage:<stage>`. */
  stage: (stage: LoadStage) => `dyno:stage:${stage}`,
} as const;

/** What `MARK.firstContent` carries: the first tiles' stages, ms (p50). */
export interface FirstContentDetail {
  /** How many tile loads the figures are over. */
  samples: number;
  queued: number;
  network: number;
  worker: number;
  decode: number;
  uploadWait: number;
  upload: number;
}

/**
 * Leaves a mark on the page's clock. `startTime` places it earlier than now
 * (a time the engine already took, `performance.now()` units). A page
 * without the User Timing API, or a clock that refuses, leaves none: the
 * mark is for measurement, never for the page's own behavior.
 */
export function leaveMark(
  name: string,
  { at, detail }: { at?: number; detail?: unknown } = {},
): void {
  try {
    performance.mark(name, {
      ...(at !== undefined && Number.isFinite(at) ? { startTime: at } : {}),
      ...(detail !== undefined ? { detail } : {}),
    });
  } catch {
    // Not a measurement page: nothing to leave.
  }
}

/** The name of a stage's state in words, for the progress card. */
export function stageTitle(stage: LoadStage, rawName: string): string {
  // An asset that isn't in the list is named "ion asset <id>": the stage
  // already says ion.
  const name = rawName.replace(/^ion asset /, "asset ");
  switch (stage) {
    case "starting":
      return "Starting the engine";
    case "ion":
      return `Asking ion for ${name}`;
    case "model":
      return `Loading ${name}`;
    case "tileset":
      return `Loading the ${name} tileset`;
    case "tiles":
      return "Loading the first tiles";
    case "ready":
      return "Ready";
    case "closer":
      return `${name}: loaded`;
  }
}

/** One line under the title, saying what the stage is doing. */
export function stageDetail(stage: LoadStage): string {
  switch (stage) {
    case "starting":
      return "Making the GPU device and compiling shaders.";
    case "ion":
      return "Finding the asset's address and credentials.";
    case "model":
      return "Fetching, decoding and uploading the model.";
    case "tileset":
      return "Reading the tileset's root file.";
    case "tiles":
      return "Fetching, decoding and uploading the nearest tiles.";
    case "closer":
      return "It draws when you zoom in closer.";
    case "ready":
      return "";
  }
}

/** A step in the progress card's list. */
export interface Step {
  stage: Exclude<LoadStage, "ready">;
  label: string;
  state: "done" | "current" | "pending";
}

/**
 * The steps a source goes through, each marked done, current or pending
 * for `stage`. An ion asset has all four; a sample tileset skips ion; a
 * model has two.
 */
export function stepsFor(
  kind: "ion" | "tileset" | "model" | "city",
  stage: LoadStage,
): Step[] {
  const plan: Array<[Step["stage"], string]> =
    kind === "ion"
      ? [
          ["starting", "Starting the engine"],
          ["ion", "Asking ion"],
          ["tileset", "Loading the tileset"],
          ["tiles", "First tiles"],
        ]
      : kind === "tileset"
        ? [
            ["starting", "Starting the engine"],
            ["tileset", "Loading the tileset"],
            ["tiles", "First tiles"],
          ]
        : [
            ["starting", "Starting the engine"],
            [
              "model",
              kind === "city" ? "Building the city" : "Loading the model",
            ],
          ];
  const order: LoadStage[] = [
    "starting",
    "ion",
    "model",
    "tileset",
    "tiles",
    "ready",
    "closer",
  ];
  const at = order.indexOf(stage);
  return plan.map(([id, label]) => {
    const index = order.indexOf(id);
    return {
      stage: id,
      label,
      state: index < at ? "done" : index === at ? "current" : "pending",
    };
  });
}

/** The kind of source a load is, for its steps (imodels load as tilesets). */
export function stepKind(source: {
  kind: "model" | "tileset" | "ion" | "imodel" | "city";
}): "ion" | "tileset" | "model" | "city" {
  return source.kind === "imodel" ? "tileset" : source.kind;
}

/** Ion's endpoint request for `asset`: `/v1/assets/<id>/endpoint`. */
function ionEndpoint(asset: number | string): RegExp {
  return new RegExp(`/v1/assets/${Number(asset)}/endpoint(?:[?#]|$)`);
}

/**
 * Whether a resource timing entry is ion answering `asset`'s endpoint
 * request with success. Another asset's answer (the viewer asks for the
 * Moon's during every load) is not this one's. The account's token turned
 * away from a public asset (401 or 404) is not the answer yet: the
 * evaluation token retries. `responseStatus` is 0 where the browser doesn't
 * report it (the entry is then not taken as an answer, and the stage waits
 * for the tileset's root).
 */
export function endpointAnswered(
  entry: { name: string; responseStatus?: number },
  asset: number | string,
): boolean {
  const status = entry.responseStatus ?? 0;
  return ionEndpoint(asset).test(entry.name) && status >= 200 && status < 300;
}

/**
 * One plain sentence for a screen reader when the stage changes, and one
 * when loading ends. `""` for a stage that says nothing.
 */
export function stageAnnouncement(
  kind: "ion" | "tileset" | "model" | "city",
  stage: LoadStage,
  rawName: string,
): string {
  const name = rawName.replace(/^ion asset /, "asset ");
  if (stage === "ready") {
    return `${rawName} loaded.`;
  }
  if (stage === "closer") {
    return `${rawName} loaded. It draws when you zoom in closer.`;
  }
  const steps = stepsFor(kind, stage);
  const at = steps.findIndex((step) => step.state === "current");
  if (at < 0) {
    return "";
  }
  const title = stageTitle(stage, name);
  return `Step ${at + 1} of ${steps.length}: ${title.charAt(0).toLowerCase()}${title.slice(1)}.`;
}

/** How long the "draws closer in" note stays when nothing else ends it, ms. */
export const CLOSER_NOTE_MS = 6000;

/** The camera moves further than this, meters, and the note has been seen. */
const CLOSER_MOVE_M = 0.01;

/** What `watchCloserNote` reads (the viewer's engine, in the page). */
export interface CloserWatch {
  /** Calls `check` after each engine tick; returns what stops it. */
  afterTick(check: () => void): () => void;
  /** The camera's position now (a copy is made; the array may be reused). */
  position(): ArrayLike<number>;
  /** The tileset has drawn its first tile. */
  firstTileDrawn(): boolean;
}

/**
 * How the "draws when you zoom in closer" note goes (CS-1714), with no click:
 * when the camera moves, when the first tile draws, or after `ms`, whichever
 * comes first. `gone` is called once, with which of the three it was.
 * Returns what stops the watch without calling `gone` (the load was replaced).
 */
export function watchCloserNote(
  watch: CloserWatch,
  gone: (why: "moved" | "drew" | "timeout") => void,
  ms: number = CLOSER_NOTE_MS,
): () => void {
  const start = Float64Array.from(watch.position());
  let done = false;
  const held: { off?: () => void } = {};
  const stop = (): void => {
    done = true;
    held.off?.();
    clearTimeout(timer);
  };
  const end = (why: "moved" | "drew" | "timeout"): void => {
    if (!done) {
      stop();
      gone(why);
    }
  };
  const timer = setTimeout(() => end("timeout"), ms);
  held.off = watch.afterTick(() => {
    if (done) {
      return;
    }
    if (watch.firstTileDrawn()) {
      end("drew");
      return;
    }
    const now = watch.position();
    let squared = 0;
    for (let i = 0; i < start.length; i++) {
      squared += ((now[i] ?? 0) - start[i]!) ** 2;
    }
    if (squared > CLOSER_MOVE_M ** 2) {
      end("moved");
    }
  });
  if (done) {
    held.off();
  }
  return stop;
}
