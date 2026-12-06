// Types for series.mjs (shared by the CLI, Dyno's views and the tests).

/** The parts of a run summary that series.mjs reads. */
export interface SeriesSummary {
  date: string;
  machine?: string;
  hardware?: string;
  device?: {
    id?: string;
    alias?: string;
    class?: string;
    hardwareKey?: string;
    hardwareChanged?: string[];
  };
  configKey?: string;
  seriesKey?: string;
  configuration?: {
    os?: string;
    browser?: string;
    browserMode?: string;
    browserArgs?: string[];
    gpuDriver?: string;
    powerPlan?: string;
  };
  state?: {
    power?: "ac" | "battery";
    thermal?: string;
    loadAverage?: number[];
    battery?: number;
  };
  power?: "ac" | "battery";
  busyMachine?: string;
}

export interface DeviceFacts {
  id?: string;
  alias?: string;
  class?: string;
  hardware?: string;
}
export function deviceOf(summary: SeriesSummary): DeviceFacts;
export function sameDevice(
  a: SeriesSummary,
  b: SeriesSummary,
):
  | { same: true; by: "id" | "alias" }
  | { same: false; by: "id" | "alias" | "none"; reason: string };
export function deviceName(summary: SeriesSummary): string;
export function deviceKeys<T extends SeriesSummary>(
  summaries: T[],
): Map<T, string>;
export function crossDevice<T extends SeriesSummary>(
  a: T,
  b: T,
  keys: Map<T, string>,
): { refused: boolean; devices: [string, string] };
export function familyOf(summary: SeriesSummary): string;

export const CONFIGURATION_FIELDS: ReadonlyArray<readonly [string, string]>;
export function osFamily(text: unknown): string | undefined;
export function browserName(text: unknown): string | undefined;
export function configurationValue(
  summary: SeriesSummary,
  field: string,
): string | undefined;

export const ALL: "*";
export interface Facets {
  device: string;
  hardwareClass: string;
  os: string;
  browser: string;
  browserMode: string;
  powerPlan: string;
  flags: string;
}
export const NO_FACETS: Facets;
export function passesFacets<T extends SeriesSummary>(
  summary: T,
  facets: Partial<Facets>,
  keys: Map<T, string>,
): boolean;
export function activeFacets(facets: Partial<Facets>): number;
export function facetOptions<T extends SeriesSummary>(
  summaries: T[],
  keys?: Map<T, string>,
): Record<keyof Facets, Array<[string, string]>>;

export function timingHealth(summary: SeriesSummary): {
  ok: boolean;
  reasons: string[];
  unknown: string[];
};

export interface Series<T extends SeriesSummary = SeriesSummary> {
  id: string;
  deviceKey: string;
  family: string;
  alias: string;
  class?: string;
  label: string;
  runs: T[];
}
export function seriesOf<T extends SeriesSummary>(
  summaries: T[],
  keys?: Map<T, string>,
): Series<T>[];
export function seriesIdOf<T extends SeriesSummary>(
  summary: T,
  keys: Map<T, string>,
): string;

export interface SeriesChange {
  index: number;
  kind: "version" | "hardware";
  label: string;
}
export function changesIn(runs: SeriesSummary[]): SeriesChange[];

export interface DeviceRow<T extends SeriesSummary = SeriesSummary> {
  key: string;
  alias: string;
  class?: string;
  enrolled: boolean;
  runs: number;
  last: T;
  configurations: number;
  hardware?: string;
}
export function devicesOf<T extends SeriesSummary>(
  summaries: T[],
  keys?: Map<T, string>,
): DeviceRow<T>[];

export function verdictOfChange(entry: {
  ratio: number | undefined;
  better: number;
  worse: number;
}): "none" | "faster" | "slower" | "unclear";
export function acrossDevices(
  entries: Array<{
    device: string;
    ratio: number | undefined;
    better: number;
    worse: number;
  }>,
  options?: { noun?: string },
): {
  tone: "none" | "faster" | "slower" | "unclear" | "mixed";
  text: string;
};
export function list(names: string[]): string;
