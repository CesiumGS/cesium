/** The quiet bars a measurement ran under, and a busy machine's words (CS-1410). */
export interface QuietBarRecord {
  /** null: the bar is off (only the background bar can be). */
  value: number | null;
  default: number;
  /** "default", or the setting that moved the bar (DYNO_QUIET_GPU). */
  source: string;
  /** Above its default, or off. */
  loosened: boolean;
}
export type QuietBarRecords = Record<
  "foreground" | "background" | "gpu" | "load",
  QuietBarRecord
>;
export function quietBarRecord(
  env?: Record<string, string | undefined>,
): QuietBarRecords;
export function isBusyMachine(bars: QuietBarRecords | undefined): boolean;
export function busyMachineText(
  bars: QuietBarRecords | undefined,
): string | undefined;
export function busyMachineFields(env?: Record<string, string | undefined>): {
  quietBars: QuietBarRecords;
  busyMachine?: string;
};
