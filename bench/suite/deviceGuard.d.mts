// Types for deviceGuard.mjs (the handbook build's guard against device data).
export function localDeviceValues(options?: {
  env?: Record<string, string | undefined>;
  limit?: number;
}): Map<string, string>;
export function findDeviceData(
  html: string,
  options?: { values?: Map<string, string> },
): string[];
