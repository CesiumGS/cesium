import type { ComponentType } from "react";
import { Api } from "./tabs/api.tsx";
import { ApiReference } from "./tabs/reference.tsx";
import { Breps } from "./tabs/breps.tsx";
import { Architecture } from "./tabs/architecture.tsx";
import { Benchmarks } from "./tabs/benchmarks.tsx";
import { Cameras } from "./tabs/cameras.tsx";
import { Clipping } from "./tabs/clipping.tsx";
import { Compatibility } from "./tabs/compatibility.tsx";
import { Compare } from "./tabs/compare.tsx";
import { Differences } from "./tabs/differences.tsx";
import { Dyno } from "./tabs/dyno.tsx";
import { Georeferencing } from "./tabs/georeference.tsx";
import { Ion } from "./tabs/ion.tsx";
import { Mobile } from "./tabs/mobile.tsx";
import { Overview } from "./tabs/overview.tsx";
import { Precision } from "./tabs/precision.tsx";
import { Rendering } from "./tabs/rendering.tsx";
import { Scene } from "./tabs/scene.tsx";
import { Selection } from "./tabs/selection.tsx";
import { Shadows } from "./tabs/shadows.tsx";
import { Unified } from "./tabs/unified.tsx";
import { Tessellation } from "./tabs/tessellation.tsx";
import { Shading } from "./tabs/shading.tsx";
import { Specs } from "./tabs/specs.tsx";
import { Vector } from "./tabs/vector.tsx";
import { TransformGraph } from "./tabs/transformGraph.tsx";

export interface Tab {
  id: string;
  label: string;
  view: ComponentType;
}

export const GROUPS: { title: string; tabs: Tab[] }[] = [
  {
    title: "The engine",
    tabs: [
      { id: "overview", label: "Overview", view: Overview },
      { id: "architecture", label: "System architecture", view: Architecture },
      { id: "core", label: "Inside the core", view: Unified },
      { id: "api", label: "Public API", view: Api },
      { id: "reference", label: "API reference", view: ApiReference },
    ],
  },
  {
    title: "Coming from 1.x",
    tabs: [
      { id: "differences", label: "Differences from 1.x", view: Differences },
      { id: "compare", label: "1.x to 2.0 API", view: Compare },
    ],
  },
  {
    title: "Placement and coordinates",
    tabs: [
      { id: "transform-graph", label: "Transform graph", view: TransformGraph },
      { id: "georeferencing", label: "Georeferencing", view: Georeferencing },
      { id: "precision", label: "Precision and accuracy", view: Precision },
      { id: "clipping", label: "Clipping", view: Clipping },
    ],
  },
  {
    title: "Geometry",
    tabs: [
      { id: "scene", label: "Scene representation", view: Scene },
      { id: "breps", label: "B-reps and geometry queries", view: Breps },
      { id: "tessellation", label: "Tessellation", view: Tessellation },
      { id: "vector", label: "Vector rendering", view: Vector },
    ],
  },
  {
    title: "Rendering",
    tabs: [
      { id: "rendering", label: "Rendering", view: Rendering },
      { id: "shading", label: "Shading and linker", view: Shading },
      { id: "shadows", label: "Shadows", view: Shadows },
      { id: "cameras", label: "Cameras", view: Cameras },
      { id: "mobile", label: "Mobile", view: Mobile },
    ],
  },
  {
    title: "Streaming",
    tabs: [
      { id: "selection", label: "Tile selection", view: Selection },
      { id: "ion", label: "Cesium ion", view: Ion },
    ],
  },
  {
    title: "Evidence and proposals",
    tabs: [
      { id: "benchmarks", label: "Benchmarks", view: Benchmarks },
      { id: "dyno", label: "Dyno", view: Dyno },
      { id: "browsers", label: "Browser compatibility", view: Compatibility },
      { id: "specs", label: "Spec extensions", view: Specs },
    ],
  },
];
export const TABS = GROUPS.flatMap((g) => g.tabs);
export const FIRST = TABS[0]!;

/**
 * The tab a docs path names, the first for no path at all, and undefined for a
 * path that names none.
 */
export const knownTab = (path: string): Tab | undefined =>
  path === ""
    ? FIRST
    : TABS.find((t) => path === t.id || path.startsWith(`${t.id}/`));

/** The tab a docs path names (`reference/Engine` is the API reference), or the first. */
export const tabOfPath = (path: string): Tab =>
  TABS.find((t) => path === t.id || path.startsWith(`${t.id}/`)) ?? FIRST;
