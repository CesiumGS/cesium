import type { ReactNode } from "react";
import type { Tileset3D } from "cesium";
import type { BingImagery, IonAsset } from "cesium/ion";
import type { GlobeKind, Viewer } from "cesium/ui";

/**
 * Cesium ion content for an example, loaded by the host (CS-1750). The host
 * keeps the credentials: the example names an asset and gets back what loads
 * it, never a token. The host decides how a load goes (Dyno asks the
 * account's token first and CesiumJS's evaluation token after a 401 or a
 * 404, CS-1703) and warns through the example's viewer when a load fails
 * for good (`"contentFailed"`, with the role and the reason, CS-1704). Each
 * method still rejects then, so the example can say what it can't show.
 *
 * An example loads ion assets only through this or through
 * `viewer.addTileset({ ion })`; it never asks ion with a token of its own.
 *
 * This is the examples' contract, not a sandbox: it keeps tokens out of what
 * an example is given, and doesn't isolate them from other code in the page.
 * An example runs in its host's page, where the host may hold a token in
 * places any script there can read (Dyno sets the ion package's default
 * token for its Viewer page, and keeps a pasted token in the browser's
 * session storage, or in local storage when remembered on the device).
 * The host's own ion requests carry the token in an Authorization header
 * through the page's fetch, so code in the page that wraps fetch or sets
 * `FetchProvider.default` can see it, and `ctx.viewer`'s ion resolver passes
 * it to a caller's fetch provider. None of this passes a token value through
 * the context.
 */
export interface ExampleIon {
  /** A terrain asset (Cesium World Terrain is 1): its URL, headers and attributions. */
  terrain(asset: number): Promise<IonAsset>;
  /** A Bing imagery asset (Bing Maps Aerial is 2). */
  imagery(asset: number): Promise<BingImagery>;
}

/**
 * Why an iModel from the host's iTwin loader (`ExampleITwin`) didn't load:
 * - `"no-key"`: the host holds no iTwin share key;
 * - `"refused"`: the iTwin Platform turned the key away (HTTP 401 or 403:
 *   wrong, revoked or expired);
 * - `"not-found"`: no such iModel for this key (HTTP 404);
 * - `"no-export"`: the iModel has no complete 3D Tiles export yet (or every
 *   export is invalid);
 * - `"no-answer"`: the request got no readable answer: the network failed, or
 *   the browser blocked it. The platform's refusals of a bad or expired key
 *   carry no CORS headers, so a browser can't tell one from a network
 *   failure and shows both this way;
 * - `"unavailable"`: the platform failed some other way.
 */
export type ExampleITwinReason =
  | "no-key"
  | "refused"
  | "not-found"
  | "no-export"
  | "no-answer"
  | "unavailable";

/**
 * What `ExampleITwin.addIModel` rejects with: `message` is a sentence safe to
 * show (no key and no signed link in it), `reason` says which case it is.
 */
export interface ExampleITwinError extends Error {
  readonly reason: ExampleITwinReason;
  /** The platform's HTTP status, when it answered. */
  readonly status?: number;
}

/**
 * iTwin Platform iModels for an example, loaded by the host, as `ExampleIon`
 * is for ion: the host keeps the share key (pasted in Dyno's Open content
 * dialog, or `VITE_ITWIN_SHARE_KEY` in `.env.local` in development), asks
 * the platform with it, and adds the iModel's latest complete 3D Tiles
 * export to the example's viewer. The example names an iModel and gets the
 * tileset back, never the key or the export's signed link. The same
 * contract and limits as `ExampleIon`: it keeps keys out of what an example
 * is given, and doesn't isolate them from other code in the page.
 */
export interface ExampleITwin {
  /**
   * Adds the iModel's latest complete 3D Tiles export to the example's
   * viewer as a tileset. Rejects with an `ExampleITwinError`. The key is
   * read when this is called, so a key pasted since the example started
   * counts.
   */
  addIModel(
    iModelId: string,
    options?: { maximumScreenSpaceError?: number },
  ): Promise<Tileset3D>;
}

/**
 * Examples (docs/design/examples-and-the-gallery.md): what users and stakeholders see, one per
 * feature or use case. Each is a module under `examples/<slug>/` whose
 * `run` builds its scene in a viewer of its own and returns what undoes
 * it; the gallery (Dyno's Examples) keeps one engine while examples come
 * and go, each in a fresh viewer on it, and shows each one's source. The shape stays small so an
 * example can move to Sandcastle or a page of its own.
 */
export interface ExampleContext {
  /**
   * A viewer of the example's own (on the gallery's shared engine), its
   * globe as the example asks (`globe`): destroyed when the example is
   * left, with everything in its world, so an example needn't restore
   * what it changed in it.
   */
  viewer: Viewer;
  /**
   * Disposed when the example is left, after its undo: `scope.use(...)`
   * anything disposable it makes (model handles, placements).
   */
  scope: DisposableStack;
  /** A panel over the view for the example's controls and readouts. */
  panel: HTMLElement;
  /**
   * Whether the host has an ion token of the person's own for its loads
   * (pasted, or `.env.local` in development). Never the token itself: no
   * token passes through the context (CS-1749, CS-1750). An example says
   * "set a token" when this is false.
   */
  hasIonToken: boolean;
  /**
   * `message` with every ion token the host holds replaced by
   * "[redacted]", for an example to call before it shows or logs a message
   * that may carry one (a failed load's error text). The host keeps the
   * tokens; the example gets only the scrubbed text.
   */
  scrubIonText(message: string): string;
  /**
   * The host's ion loader: terrain and imagery assets, resolved with the
   * host's credentials (see `ExampleIon`).
   */
  ion: ExampleIon;
  /**
   * The host's iTwin loader: iModels, added with the host's share key (see
   * `ExampleITwin`).
   */
  itwin: ExampleITwin;
  /** Aborted when the example is left, before its disposer runs. */
  signal: AbortSignal;
  /**
   * The example's URL parameters when it started (a deep link's), as
   * free-form text. Each example's own: switching examples clears them.
   * Values written by `setParams` round-trip exactly. The router coerces
   * hand-typed ones as JSON: `?n=1.50` reads as "1.5", `1e3` as "1000", and
   * `true`, `false`, `null` and objects are dropped.
   */
  params: Readonly<Record<string, string>>;
  /**
   * Sets some of the parameters, replacing the URL's rather than adding a
   * history entry; `undefined` removes one.
   */
  setParams(next: Readonly<Record<string, string | undefined>>): void;
  /**
   * Calls `callback` with all the parameters when navigation (back,
   * forward) changes them, not for the example's own `setParams`. Returns
   * what stops it.
   */
  watchParams(
    callback: (params: Readonly<Record<string, string>>) => void,
  ): () => void;
  /**
   * An absolute URL that opens this example with exactly `params`
   * (undefined and empty ones dropped), for a "Copy link" button: the host
   * builds it, so the example needn't know the page's address or routes.
   */
  link(params: Readonly<Record<string, string | undefined>>): string;
  /**
   * Names a tileset the example added (`"osm"`), for hosts that measure
   * it: Dyno's example scenes report its tiles and requests under the
   * name (`tiles.osm`). The globe is named `terrain` by the host. Changes
   * nothing in the scene; the gallery ignores it.
   */
  label(tileset: Tileset3D, name: string): void;
}

/**
 * A URL parameter an example reads, declared so Dyno can check and label
 * it (`param.<name>` settings: `--sweep param.x=1,4,10`). The example still
 * reads `params` as text and keeps its own defaults.
 */
export type ExampleParam = {
  name: string;
  /** A person's name for it ("exaggeration factor"). */
  label: string;
} & (
  | { type: "number" | "integer"; min: number; max: number }
  | { type: "enum"; values: readonly string[] }
  | { type: "boolean" }
);

/** Removes what `run` added. */
export type Dispose = () => void;

/**
 * What `run` may return instead of a bare `Dispose`: the same, with a
 * React panel the gallery renders in its own tree (so it has the gallery's
 * theme, portals and focus handling) in the controls, in place of
 * `context.panel`. It is removed before `dispose` runs. An example that
 * returns a `Dispose` fills `context.panel` itself, as before.
 */
export interface ExampleRun {
  dispose: Dispose;
  panel?: ReactNode;
}

export interface ExampleModule {
  run(
    context: ExampleContext,
  ): Promise<Dispose | ExampleRun> | Dispose | ExampleRun;
}

/** An example as the gallery lists it. */
export interface ExampleInfo {
  /** The route segment: /#/examples/<id>. */
  id: string;
  title: string;
  /** One or two sentences: what it shows. */
  description: string;
  /** Topics, for finding it ("Terrain", "Custom shading"). */
  labels: string[];
  /** The globe it is built on. */
  globe: GlobeKind;
  /**
   * Where its panel goes: over the view's top right ("overlay", the
   * default: a few controls) or in a column beside the view ("side": an
   * editor or other tools that want the room).
   */
  layout?: "overlay" | "side";
  /**
   * The corner of the view the viewer's inspector (frame rate, timings,
   * memory) sits in: "top-left" (the default), or "bottom-left" for an
   * example that keeps its own controls over the view's top left.
   */
  inspector?: "top-left" | "bottom-left";
  /** Its panel's heading, where "Controls" undersells it (a story, facts). */
  panelTitle?: string;
  /**
   * A side layout that stacks in a narrow window (900 px or less): the view
   * first, the panel under it at its full height, the page scrolling. Only
   * for a panel that reads top to bottom; one built on its own scrollers
   * (the frames explorer's tabs, sheet and sticky picker) keeps the side
   * layout, which gives them a bounded height.
   */
  stackNarrow?: boolean;
  /**
   * Its viewer shows no warning notice over the view (`ViewerOptions.warningNotice`):
   * the example lists the problems in its own panel.
   */
  noWarningNotice?: boolean;
  /** The parameters it reads that Dyno may set and sweep. */
  params?: readonly ExampleParam[];
  /**
   * false: the host's shared `camera` parameter doesn't apply, for an
   * example whose camera is the point of it.
   */
  pose?: false;
  load: () => Promise<ExampleModule>;
  /** Its module's source, as shown beside it. */
  source: () => Promise<string>;
}
