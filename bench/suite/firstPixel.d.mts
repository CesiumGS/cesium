/** Time to first pixel of Dyno's viewer, stage by stage (firstPixel.mjs, CS-1702). */
export const MODULE: RegExp;
export const FRAME_DATA: RegExp;
export const WASM: Record<"cesium-runtime" | "Draco" | "Basis", RegExp>;
export const ION_ENDPOINT: RegExp;
export const MARKS: {
  hostReady: string;
  loadStart: string;
  tilesetRoot: string;
  framed: string;
  firstContent: string;
  laterRound: string;
};

export function firstPixelHooks(): void;

/** `[start, end]` pairs, ms. */
export type Span = readonly number[];
export interface CompileRound {
  from: number;
  to: number;
  count: number;
}
export function compileRounds(compiles: Span[]): CompileRound[];
export function routeAsset(route: string): string | undefined;
export function firstFrameAfter(
  frames: Span[],
  at: number | undefined,
): number | undefined;
export function requestLabel(name: string): string;

export interface FirstPixelResource {
  name: string;
  startTime: number;
  responseEnd: number;
  status?: number;
}
export interface FirstPixelMark {
  name: string;
  at: number;
  detail?: unknown;
}
export interface FirstPixelLoad {
  marks?: Record<string, number>;
  userMarks?: FirstPixelMark[];
  resources?: FirstPixelResource[];
  frames?: Span[];
  compiles?: Span[];
  workers?: Array<{ file?: string; created?: number; first?: number }>;
  wasm?: Array<[string, number | undefined, number | undefined]>;
  asset?: string;
}
export interface FirstPixelStage {
  id: string;
  name: string;
  from: number;
  to: number;
  ms: number;
  count?: number;
  status?: number;
}
export interface FirstPixelAnalysis {
  metrics: {
    firstPixelMs?: number;
    skyFrameMs?: number;
    contentInWorldMs?: number;
    modulesMs?: number;
    deviceMs?: number;
    engineMs?: number;
    tilesetRootMs?: number;
    pipelineRounds: number;
    ionRoundTrips: number;
    ionOtherEndpoints: number;
    requests: number;
    moduleRequests: number;
  };
  stages: FirstPixelStage[];
  phases: Array<{ name: string; from: number; to: number; ms: number }>;
  firstTiles?: Record<string, number | undefined>;
  requestLog: Array<[string, number | undefined, number | undefined, number | undefined]>;
}
export function analyzeFirstPixel(raw: FirstPixelLoad): FirstPixelAnalysis;
export function largestCosts(
  loads: FirstPixelAnalysis[],
  count?: number,
): Array<{ id: string; name: string; ms: number | undefined; loads: number }>;
