// Types for reuse.mjs (only what the tests read).
export function storedRuns(
  directory: string,
  options: {
    reuseKey: string;
    power?: "ac" | "battery";
    method: string;
    days: number;
  },
): Array<{ file: string; date: number; engineKey: string; run: unknown }>;
/** The device ID (or, unenrolled, none), its hardware key and its configuration key. */
export function reuseKey(record: {
  device: { id?: string; hardwareKey: string };
  configuration: { configKey: string };
}): string;
