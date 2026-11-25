/** The luminance change above which a pixel counts as changed. */
export const DEFAULT_THRESHOLD: number;
/** A step whose share is above this counts in the summary: 1%. */
export const DEFAULT_STEP_SHARE: number;
/** The linear luminance (0 to 1) of an 8-bit sRGB color. */
export function linearLuminance(r: number, g: number, b: number): number;
/** The linear luminance of every pixel of packed 8-bit sRGB, three bytes each. */
export function luminanceOf(rgb: Uint8Array): Float64Array;
/** The share of pixels that changed by more than the threshold, and the largest change. */
export function compareLuminance(
  before: Float64Array,
  after: Float64Array,
  threshold: number,
): { share: number; maxChange: number };
/** The recorder's images in a folder, in tick order. */
export function listImages(folder: string): { tick: number; path: string }[];
export interface JumpRow {
  tick: number;
  share: number;
  maxChange: number;
}
export interface JumpResult {
  rows: JumpRow[];
  peakShare: number;
  peakTick: number;
  stepsAbove: number;
}
/** Compares each rendered image of a recording with the one before it. */
export function frameJumps(
  folder: string,
  options?: { threshold?: number; stepShare?: number },
): Promise<JumpResult>;
/** The CSV text of a result's rows. */
export function formatCsv(rows: JumpRow[]): string;
export function parseArgs(argv: string[]): {
  folder?: string;
  threshold: number;
  stepShare: number;
  out?: string;
  help: boolean;
};
