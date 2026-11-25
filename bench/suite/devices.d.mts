// Types for devices.mjs (the CLI, the tests and the dev server).
export interface GpuAdapter {
  vendor: string;
  architecture: string;
  description: string;
}

export interface Hardware {
  platform: string;
  cpu: string;
  cores: number;
  memoryGiB: number;
  gpus: GpuAdapter[];
  form: "laptop" | "desktop" | "unknown";
  source: "os";
}

export interface EnrolledDevice {
  version: 1;
  id: string;
  alias: string;
  label?: string;
  class: string;
  hardware: Hardware;
  hardwareKey: string;
  enrolled: string;
}

export interface LegacyMatch {
  /** The alias runs had before enrollment. */
  alias?: string;
  cpu: string;
  cores: number;
  memoryGiB: number;
  gpu?: string;
}

export interface LegacyClaim {
  version: 1;
  device: string;
  match: LegacyMatch;
  claimed: string;
}

export interface DeviceRecord {
  id?: string;
  enrolled?: false;
  alias: string;
  label?: string;
  hardware: Hardware;
  hardwareKey: string;
  class: string;
  hardwareChanged?: { enrolledKey: string; fields: string[] };
}

export interface Configuration {
  configKey: string;
  seriesKey: string;
  tools?: Record<string, string | undefined>;
  [field: string]: unknown;
}

export interface RunState {
  before: Record<string, unknown>;
  during?: Record<string, unknown>;
}

type Exec = (file: string, args: string[]) => string | undefined;
type Env = Record<string, string | undefined>;

export const DEVICE_ID: RegExp;
export function deviceDirectory(env?: Env): string;
export function newDeviceId(random?: (size: number) => Uint8Array): string;
export function scrub(
  text: unknown,
  names?: string[],
  replacement?: string,
): string;
export function scrubDeep<T>(value: T, names?: string[]): T;
export function displayPath(path: string, env?: Env): string;
export function isTemporary(directory: string, env?: Env): boolean;
export function osSeries<T>(text: T): T;
export function productName<T>(text: T): T;
export function prepareDevice(options?: { env?: Env }): {
  enrolled?: EnrolledDevice;
  hardware: Hardware;
};
export function gpuArchitecture(vendor: string | undefined, description: string): string;
export function gpuAdapters(options: {
  platform: string;
  arch: string;
  exec?: Exec;
  names?: string[];
}): GpuAdapter[];
export function machineForm(options?: {
  platform?: string;
  exec?: Exec;
  hasBattery?: boolean;
}): Hardware["form"];
export function ownNames(options?: {
  host?: string;
  user?: string;
  env?: Env;
}): string[];
export function readHardware(options?: {
  platform?: string;
  cpuArch?: string;
  cpuList?: Array<{ model: string }>;
  memoryBytes?: number;
  exec?: Exec;
  names?: string[];
  form?: Hardware["form"];
}): Hardware;
export function hardwareKey(hardware: Hardware): string;
export function deviceClass(hardware: Hardware): string;
export function aliasProblem(alias: unknown, names?: string[]): string | undefined;
export function readDevice(
  directory?: string,
  env?: Env,
): EnrolledDevice | undefined;
export function readLegacyClaim(directory?: string): LegacyClaim | undefined;
export function runAlias(options?: { env?: Env; directory?: string }): string;
export function legacyMatch(hardware: Hardware, alias?: string): LegacyMatch;
export function legacyMatches(
  results: unknown,
  match: LegacyMatch,
  fileAlias?: string,
): boolean;
export function enrollDevice(options: {
  directory?: string;
  alias: string;
  label?: string;
  cls?: string;
  hardware?: Hardware;
  names?: string[];
  now?: Date;
  random?: (size: number) => Uint8Array;
  env?: Env;
  previousAlias?: string;
  write?: boolean;
}): {
  device: EnrolledDevice;
  claim: LegacyClaim | undefined;
  written: boolean;
  claimKept: boolean;
  aliasDropped: boolean;
};
export function hardwareDifferences(enrolled: Hardware, live: Hardware): string[];
export function deviceRecord(options: {
  enrolled?: EnrolledDevice;
  alias: string;
  hardware: Hardware;
}): DeviceRecord;
export function configurationOf(
  environment: unknown,
  options?: { servedFrom?: string; names?: string[] },
): Configuration;
export function powerSource(environment: unknown): "ac" | "battery" | undefined;
export function stateOf(
  environment: unknown,
  extra?: object,
  names?: string[],
): RunState;
export function runRecords(options: {
  environment: unknown;
  enrolled?: EnrolledDevice;
  alias: string;
  hardware: Hardware;
  servedFrom?: string;
  names?: string[];
}): { device: DeviceRecord; configuration: Configuration; state: RunState };
export function legacyIdentity(
  results: unknown,
  claim?: LegacyClaim,
  device?: EnrolledDevice,
  fileAlias?: string,
): {
  device?: { id: string; alias: string; class: string };
  configuration: Configuration;
  state: RunState;
};
export function runDevice(
  results: unknown,
  claim?: LegacyClaim,
  device?: EnrolledDevice,
  fileAlias?: string,
): { id?: string; alias?: string; class?: string } | undefined;
export function readStore(
  directory: string,
  claim?: LegacyClaim,
  device?: EnrolledDevice,
): Array<{
  id: string;
  date: Date;
  machine?: string;
  device?: { id?: string; alias?: string; class?: string };
  legacy: boolean;
}>;
export function identityRecords(options: {
  environment: unknown;
  identity: { machine: string; servedFrom: string };
  env?: Env;
  prepared?: { enrolled?: EnrolledDevice; hardware: Hardware };
  names?: string[];
}): {
  device: DeviceRecord;
  configuration: Configuration;
  state: RunState;
  environment: Record<string, unknown>;
};
export function shadowedAlias(options?: { env?: Env }): string | undefined;
