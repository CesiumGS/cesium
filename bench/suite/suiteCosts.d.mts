// Types for suiteCosts.mjs (the tests).
export const ESTIMATE_FROM: number;
export interface SuiteEstimate {
  id: string;
  command: string;
  estimated_duration_s: number | "unknown";
  cost: {
    machine_time_s: number | "unknown";
    exclusive: boolean;
    lock: "benchmark" | null;
    gpu: boolean;
    needs_quiet: boolean;
  };
  basis: {
    from: string;
    measurements: number;
    shortest_s: number;
    longest_s: number;
    latest: string;
  } | null;
}
export function suiteEstimates(options?: {
  env?: Record<string, string | undefined>;
  fake?: boolean;
}): SuiteEstimate[];
