/**
 * The Moon's map from Cesium Moon Terrain through ion (CS-269): ion
 * resolves the asset, and core's loader reads and composes it in a worker
 * (`loadMoonMapFromUrl`, core's io/moonMapLoad.ts), as it would from any
 * server.
 */
import type { MoonMap } from "@cesium/core";
import { loadMoonMapFromUrl } from "@cesium/core/internal";
import { resolveIonAsset, type IonOptions } from "./ion.ts";

/** Cesium Moon Terrain's ion asset. */
export const CESIUM_MOON_TERRAIN = 2684829;

/**
 * Reads the Moon's map from Cesium Moon Terrain (ion asset 2684829), at the
 * band's `level` (2: 8 × 4 tiles of 256², a map of 2048 × 1024; each level
 * doubles it). Rejects without access to the asset; a polar cap that does
 * not load leaves the band's last row stretched over it, and a warning.
 * Aborting `signal` rejects with an AbortError; so does `timeoutMs`
 * (default two minutes) passing, with an Error.
 */
export async function loadIonMoonMap(
  options: IonOptions & {
    level?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<MoonMap> {
  const asset = await resolveIonAsset(CESIUM_MOON_TERRAIN, options);
  const { image, warnings, mean } = await loadMoonMapFromUrl(asset.url, {
    headers: asset.headers,
    ...(options.level !== undefined ? { level: options.level } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.timeoutMs !== undefined
      ? { timeoutMs: options.timeoutMs }
      : {}),
  });
  return { image, attributions: asset.attributions, warnings, mean };
}
