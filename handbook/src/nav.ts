/**
 * Where the handbook's pages live in the address bar, so one set of tabs
 * serves both homes: Dyno's Docs page (`#/docs/<tab>/<section>`) and the
 * exported single page (`#/<tab>/<section>`). A page picks its home once,
 * before it draws anything (`setDocsBase`); links, section scrolling and the
 * API reference read it from here and never write `#/` themselves.
 *
 * No DOM at import, so tests read it without a browser.
 */

/** The exported page's base, and the default. */
export const EXPORT_BASE = "#/";
/** Dyno's Docs page. */
export const DYNO_BASE = "#/docs/";

let base = EXPORT_BASE;

/** Chooses this page's home; the first thing a page does. */
export function setDocsBase(next: string): void {
  base = next;
}

/** Whether this page is Dyno's Docs page, not the exported page. */
export const inDyno = (): boolean => base === DYNO_BASE;

/** A link to one of Dyno's own pages (`dynoHref("examples")`), for a tab read inside Dyno. */
export const dynoHref = (page: string): string => `#/${page}`;

/** A link to a docs path: `docsHref("transform-graph/compiler")`. */
export const docsHref = (path: string): string => `${base}${path}`;

/**
 * The docs path a hash names (`#/docs/reference/Engine` is `reference/Engine`),
 * or undefined when the hash is somewhere else. A bare `#/docs` is the
 * docs' first page, an empty path.
 */
export function docsPathOf(
  hash: string,
  from: string = base,
): string | undefined {
  if (hash.startsWith(from)) {
    return hash.slice(from.length);
  }
  return hash === from.replace(/\/$/, "") ? "" : undefined;
}

/** The current hash's docs path, or an empty one. */
export const currentDocsPath = (): string => docsPathOf(location.hash) ?? "";

/**
 * The current path's parts: the tab's id, then the tab's own (a section, a
 * scene, a symbol).
 */
export const docsSegments = (): string[] => currentDocsPath().split("/");

/** Points the address bar at a docs path without adding a history entry. */
export function replaceDocsPath(path: string): void {
  history.replaceState(history.state, "", docsHref(path));
}
