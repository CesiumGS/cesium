import type {
  TidalDatum,
  TidalSurfaces,
} from "../packages/crs/src/engineering/tidal.ts";
import type { TidalRegion } from "./tidalRegions.mjs";
export const TIDAL_FLAG: "--tidal";
export const TIDAL_COMMAND: string;
export const TIDAL_FORMAT: 1;
export function tidalDataDirectory(
  env?: Record<string, string | undefined>,
): string;
export function tidalRequested(
  argv: readonly string[],
  regions?: readonly { name: string }[],
): string[] | undefined;
export function tidalNotice(regions?: readonly TidalRegion[]): string;
export function tidalStored(directory?: string): string[];
export type TidalStep =
  | { state: "skipped" | "current" | "fetched" }
  | { state: "failed"; warning: string };
export function ensureTidalData(options?: {
  argv?: readonly string[];
  store?: string;
  regions?: readonly TidalRegion[];
  origin?: string;
  fetch?: typeof fetch;
  download?: { stallMs?: number; retries?: number; retryDelayMs?: number };
  log?: (line: string) => void;
}): Promise<TidalStep>;
export function removeTidalStore(store: string): void;
export const TIDAL_UNSCOPED_REGIONS: number;
export function loadTidalSurfaces(options?: {
  directory?: string;
  regions?: readonly string[];
  datums?: readonly TidalDatum[];
  areaOfInterest?: {
    west: number;
    south: number;
    east: number;
    north: number;
  };
  registry?: readonly TidalRegion[];
}): TidalSurfaces;
