// Types for deviceLost.mjs (the runner and its tests).
export function deviceLost(
  metrics: { reason?: string; status?: string } | undefined,
): boolean;

export class Browsers<B extends { close(): Promise<void> }> {
  constructor(launch: (kind: string) => Promise<B>);
  of(kind: string): Promise<B>;
  close(kind: string): Promise<void>;
  closeAll(): Promise<void>;
}

export interface LostDeviceRecord {
  scene: string;
  scenario: string;
  config: string;
  rep: number;
  message: string;
  browser: string;
  action: string;
}

export class LostDevices {
  constructor(browsers: { close(kind: string): Promise<void> });
  skipReason(scene: string, scenario: string): string | undefined;
  after(
    run: {
      scene: string;
      scenario: string;
      config: string;
      rep: number;
      kind: string;
    },
    metrics: { reason?: string; message?: string } | undefined,
  ): Promise<boolean>;
  readonly records: LostDeviceRecord[];
}
