/**
 * The headline changes the Results views share (views/runParts.tsx
 * re-exports them): each run's baseline and candidate, and per metric the
 * candidate over the baseline, scene by scene and as a geometric mean. No
 * UI here, so Node tests import it.
 */
import { comparableGpu, GPU_METRICS } from "./gpuTimer.mjs";
import { ratio as bootstrapRatio } from "./stats.mjs";
import {
  cellKey,
  cellTitle,
  geomean,
  type Cell,
  type Summary,
} from "./data.ts";
import { isRelease } from "./engines.mjs";

/** A run's baseline and candidate configurations (as its report picks them). */
export function pairOf(s: Summary): { base: string; cand?: string } {
  const base =
    s.baseline && s.configs.includes(s.baseline)
      ? s.baseline
      : (s.configs.find(isRelease) ?? s.configs[0] ?? "");
  const cand =
    s.candidate && s.configs.includes(s.candidate) && s.candidate !== base
      ? s.candidate
      : s.configs.find((c) => c !== base);
  return { base, cand };
}

export interface SceneChange {
  key: string;
  title: string;
  value: number;
  /** With intervals only: whether the 95% interval excludes no change. */
  separated?: boolean;
}

/**
 * Candidate over baseline per scene for one metric. With `intervals`,
 * each ratio is bootstrapped (slower) so better and worse can be counted.
 */
export function sceneChanges(
  s: Summary,
  key: string,
  { intervals = false }: { intervals?: boolean } = {},
): SceneChange[] {
  const { base, cand } = pairOf(s);
  if (!cand) {
    return [];
  }
  const out: SceneChange[] = [];
  for (const cell of s.scenes) {
    if (cell.config !== cand) {
      continue;
    }
    const baseCell = s.scenes.find(
      (c) => c.config === base && cellKey(c) === cellKey(cell),
    );
    const b = baseCell?.metrics[key];
    const c = cell.metrics[key];
    if (!b || !c || !gpuComparable(key, baseCell!, cell)) {
      continue;
    }
    if (intervals) {
      const r = bootstrapRatio(b.values, c.values);
      if (r?.value !== undefined && r.value > 0) {
        out.push({
          key: cellKey(cell),
          title: cellTitle(cell),
          value: r.value,
          separated: r.separated,
        });
      }
    } else if (b.median > 0 && c.median > 0) {
      out.push({
        key: cellKey(cell),
        title: cellTitle(cell),
        value: c.median / b.median,
      });
    }
  }
  return out;
}

/**
 * Whether two cells' values of `key` compare: for a GPU metric, only
 * from the same timer (gpuTimer.mjs `comparableGpu`; 1.x's and 2.0's
 * aren't measured alike, FRAME_TIMING.md).
 */
function gpuComparable(key: string, a: Cell, b: Cell): boolean {
  return !(key in GPU_METRICS) || comparableGpu(a.gpuTimer, b.gpuTimer);
}

/**
 * Scenes where both engines measured `key` but by different GPU timers,
 * so no ratio is taken (the Overview says why its tile is empty).
 */
export function incomparableScenes(s: Summary, key: string): number {
  if (!(key in GPU_METRICS)) {
    return 0;
  }
  const { base, cand } = pairOf(s);
  return s.scenes.filter((cell) => {
    if (cell.config !== cand || !cell.metrics[key]) {
      return false;
    }
    const b = s.scenes.find(
      (c) => c.config === base && cellKey(c) === cellKey(cell),
    );
    return !!b?.metrics[key] && !gpuComparable(key, b, cell);
  }).length;
}

/** A run's headline change for one metric: the geometric mean across scenes. */
export function headline(s: Summary, key: string) {
  const changes = sceneChanges(s, key);
  return {
    ratio: geomean(changes.map((c) => c.value)),
    scenes: changes.length,
  };
}
