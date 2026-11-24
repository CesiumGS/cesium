// What the runner does when a run loses its GPU device (CS-1152;
// AGENTS.md, GPU safety: never repeat the workload that lost it).
//
// A run whose engine lost its WebGPU device fails with `reason:
// "device-lost"` (frameTiming.ts `DeviceLostError`). The runner then
// stops that scene and scenario: its remaining repetitions and
// configurations aren't run, and say why. It closes the browser the run
// used, since Chromium may refuse WebGPU in it from then on, and goes on
// to the next scene and scenario in a fresh one. The suite goes on rather
// than stopping: the lost device belongs to one workload, and the other
// scenes measure apart from it, in a new browser and GPU process.

/** Whether a run's metrics say its GPU device was lost. */
export const deviceLost = (metrics) => metrics?.reason === "device-lost";

/**
 * The runner's browsers, one per kind ("vsync", "uncapped"), launched
 * when first asked for and closable, so a run after a lost device gets a
 * fresh one.
 */
export class Browsers {
  /** `launch(kind)` makes a browser of that kind. */
  constructor(launch) {
    this.launch = launch;
    this.open = new Map();
  }

  /** The browser of `kind`, launched if there's none. */
  async of(kind) {
    let browser = this.open.get(kind);
    if (!browser) {
      browser = this.launch(kind);
      this.open.set(kind, browser);
    }
    return browser;
  }

  /** Closes the browser of `kind`, if one is open; the next `of` launches another. */
  async close(kind) {
    const browser = this.open.get(kind);
    this.open.delete(kind);
    if (browser) {
      await (await browser).close();
    }
  }

  async closeAll() {
    for (const kind of [...this.open.keys()]) {
      await this.close(kind);
    }
  }
}

/**
 * The scenes and scenarios that lost their GPU device in this run, and
 * what the runner did about it (`results.deviceLost`).
 */
export class LostDevices {
  constructor(browsers) {
    this.browsers = browsers;
    /** `${scene}|${scenario}` to the record of the run that lost it. */
    this.lost = new Map();
  }

  /** Why the runs of a scene and scenario are skipped, if they are. */
  skipReason(scene, scenario) {
    const at = this.lost.get(`${scene}|${scenario}`);
    return at
      ? `not run: the WebGPU device was lost in ${at.config} #${at.rep + 1} of this scene and scenario (${at.message})`
      : undefined;
  }

  /**
   * After a run: when it lost its device, records it, closes the browser
   * of `kind` it ran in, and returns true.
   */
  async after({ scene, scenario, config, rep, kind }, metrics) {
    if (!deviceLost(metrics)) {
      return false;
    }
    const record = {
      scene,
      scenario,
      config,
      rep,
      message: metrics.message ?? "lost",
      browser: kind,
      action:
        "skipped the scene and scenario's remaining runs; closed the browser; the next scene runs in a fresh one",
    };
    this.lost.set(`${scene}|${scenario}`, record);
    await this.browsers.close(kind);
    return true;
  }

  /** The records, for the results file. */
  get records() {
    return [...this.lost.values()];
  }
}
