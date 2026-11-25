// Types for manifest.mjs (the parts TypeScript callers use).
import type { Dataset, ExampleScene, Scene } from "./schema.ts";

export interface Catalog {
  datasets: Dataset[];
  scenes: Scene[];
  /** Group D (dev.json and a private manifest's). */
  exampleScenes: ExampleScene[];
  scenarios: unknown[];
  setups: unknown[];
  budgets: unknown[];
  areas: unknown[];
  tiers: unknown[];
  engines: { default: string[]; baseline?: string; candidate?: string };
  /** 1: the public catalog; 2 with a private manifest. */
  sources: number;
}
export function loadCatalog(manifest?: string): Catalog;
export function isExampleScene(scene: unknown): scene is ExampleScene;
export function allScenes(catalog: Catalog): Array<Scene | ExampleScene>;
export function sceneDatasets(
  catalog: Catalog,
  scene: Scene | ExampleScene,
): Array<Dataset | undefined>;
/** How many of `datasets` stream as tilesets (terrain and 3D Tiles). */
export function streamedTilesets(
  datasets?: ReadonlyArray<{ kind?: string } | undefined>,
): number;
export interface SkippedScenario {
  scene: string;
  sceneTitle: string;
  scenario: string;
  reason: string;
}
export function skipReason(
  scene: Scene | ExampleScene,
  scenarioId: string,
): string | undefined;
export function splitSkipped(
  scene: Scene | ExampleScene,
  scenarios: Array<{ id: string }>,
): { run: Array<{ id: string }>; skipped: SkippedScenario[] };
export function scenarioPlan<T extends { id: string }>(
  scene: Scene | ExampleScene,
  scenarios: T[],
  exampleScenario: T,
): { run: T[]; skipped: SkippedScenario[] };
export const ENGINE_FORMATS: Record<string, string[]>;
export function unsupportedReason(
  catalog: Catalog,
  scene: Scene | ExampleScene,
  engine: string,
): string | undefined;
