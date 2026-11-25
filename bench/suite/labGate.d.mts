// Types for labGate.mjs (only what the tests read).
export interface LabGate {
  id: string;
  paths: string[];
}
export interface GateReport {
  suite: string;
  cases: number;
  failed: { name: string; why: string }[];
  worstRatio: number;
  worstCase: string | null;
}
export const LAB_GATES: LabGate[];
export function gatedSuites(files: string[], gates?: LabGate[]): string[];
export function suitesToRun(
  named: string[],
  files: string[],
  gates?: LabGate[],
): string[];
export function gateReport(suite: string, rows: unknown): GateReport;
export function gateOutcome(
  results: Record<string, unknown>,
  adapter?: { vendor?: string; architecture?: string; description?: string } | null,
  gates?: LabGate[],
): { exitCode: number; lines: string[]; gates: GateReport[] };
