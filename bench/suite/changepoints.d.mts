// Types for changepoints.mjs (shared by the CLI and Dyno).
export interface ChangePoint {
  index: number;
  p: number;
}
export interface Alert {
  id: string;
  /** The id before devices (the GPU in place of the device and family): saved triage under it still applies. */
  legacyId: string;
  metric: string;
  scene: string;
  title: string;
  config: string;
  /** The GPU the runs reported. */
  hardware: string;
  /** The series: a device (its alias) and its configuration family. */
  device: string;
  deviceKey: string;
  class?: string;
  family: string;
  kind: "regression" | "improvement";
  change: number;
  p: number;
  before: { median: number; runs: number };
  after: { median: number; runs: number };
  range: {
    from: { commit: string; subject?: string; date: string; run: string };
    to: { commit: string; subject?: string; date: string; run: string };
  };
}
export function changePoints(
  values: number[],
  options?: { alpha?: number; minSize?: number; permutations?: number; seed?: number },
): ChangePoint[];
/** Alerts that are one change: across scenes, and across devices over one commit range. */
export interface AlertGroup {
  key: string;
  alerts: Alert[];
  lead: Alert;
  /** The devices in the group, the lead's first. */
  devices: string[];
}
export function groupAlerts(alerts: Alert[]): AlertGroup[];
export function describeDevices(
  devices: string[],
  measuring?: string[],
): string;
export function detectAlerts(
  summaries: unknown[],
  metrics: string[],
  options?: { minChange?: number; minRuns?: number; alpha?: number },
): Alert[];
export const ALERT_STATES: string[];
export const ALERT_METRICS: string[];
/** The triage entry for an alert: under its id, else under its older `legacyId`. */
export function triageOf<T>(triage: Record<string, T>, alert: Alert): T | undefined;
