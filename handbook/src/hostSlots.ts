import type { ComponentType } from "react";

/**
 * Parts only the page that hosts the tabs can supply. Dyno's Docs page sets
 * the live viewer (bench/suite/views/DocsViewer.tsx) before any tab draws; the
 * export has none, and its tab shows a picture and how to run Dyno instead.
 * The handbook never imports Dyno's code: the host hands it in.
 */
let liveViewer: ComponentType | undefined;

/** Called by the host page, once, before the tabs draw. */
export function setLiveViewer(component: ComponentType): void {
  liveViewer = component;
}

/** The host's live viewer, when it has one. */
export const getLiveViewer = (): ComponentType | undefined => liveViewer;
