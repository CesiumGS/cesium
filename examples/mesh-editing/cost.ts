/**
 * What a drag costs, measured: per tick that drew an edit, the geometry the
 * page handed the engine (its own count of `MeshData` bytes and meshes,
 * exact), the engine's own count of the CPU-side GPU work in that tick
 * (`FrameStats.work`, for the whole tick, not only the edit's), the
 * engine's main-thread render time (`FrameStats.lastCpuMs`), the page's own
 * rebuild time, and the GPU time of those ticks as `Engine.gpuSample`
 * reports them a few ticks late. Nothing is estimated: a value the engine
 * didn't give is "can't tell".
 */

/** The engine's counts for one tick (`GpuWork`'s fields this reads). */
export interface TickWork {
  uploadCalls: number;
  uploadBytes: number;
  copyCalls: number;
  copyBytes: number;
  createdCount: number;
  createdBytes: number;
}

/** What one edit tick measured. */
interface TickSample {
  tick: number;
  meshes: number;
  pageBytes: number;
  pageMs: number;
  cpuMs: number;
  work: TickWork | undefined;
}

export type Strategy = "split" | "whole";

export const STRATEGY_LABELS: Record<Strategy, string> = {
  split: "Split",
  whole: "Whole mesh",
};

/** One drag's measurements, and their summary for the panel. */
export class DragCost {
  /** The latest `size` ticks' samples and GPU times: a long drag keeps a bounded window. */
  readonly samples: TickSample[] = [];
  readonly gpuMs: number[] = [];
  /** Every tick the drag drew in, the window's and those before it. */
  ticks = 0;
  /** Made once when the drag started (the split's static draws), not per tick. */
  setupBytes = 0;
  setupMeshes = 0;
  private pending: { meshes: number; bytes: number; ms: number } | undefined;
  private lastGpuSamples = -1;

  constructor(
    readonly strategy: Strategy,
    readonly label: string,
    private readonly size = 600,
  ) {}

  /** Geometry the page gave the engine for the coming tick. */
  edit(meshes: number, bytes: number, ms: number): void {
    const p = (this.pending ??= { meshes: 0, bytes: 0, ms: 0 });
    p.meshes += meshes;
    p.bytes += bytes;
    p.ms += ms;
  }

  /**
   * After a tick: when it rendered and an edit was waiting, the edit's
   * sample, with the engine's counts for the tick. Returns whether it took one.
   */
  afterTick(engine: {
    rendered: boolean;
    tick: number;
    cpuMs: number;
    work: TickWork | undefined;
  }): boolean {
    if (!this.pending || !engine.rendered) {
      return false;
    }
    this.samples.push({
      tick: engine.tick,
      meshes: this.pending.meshes,
      pageBytes: this.pending.bytes,
      pageMs: this.pending.ms,
      cpuMs: engine.cpuMs,
      work: engine.work && { ...engine.work },
    });
    if (this.samples.length > this.size) {
      this.samples.shift();
    }
    this.ticks++;
    this.pending = undefined;
    return true;
  }

  /** A GPU time sample (`Engine.gpuSample`): kept when it is new and belongs to an edit tick. */
  gpu(sample: { samples: number; tick: number; ms: number }): boolean {
    if (sample.samples === this.lastGpuSamples) {
      return false;
    }
    this.lastGpuSamples = sample.samples;
    if (
      !Number.isFinite(sample.ms) ||
      !this.samples.some((s) => s.tick === sample.tick)
    ) {
      return false;
    }
    this.gpuMs.push(sample.ms);
    if (this.gpuMs.length > this.size) {
      this.gpuMs.shift();
    }
    return true;
  }

  /**
   * The panel's rows: a name, this drag's value and the same for ticks
   * without an edit (`baseline`), where that means something.
   */
  rows(baseline?: Baseline): Array<[string, string, string]> {
    const n = this.samples.length;
    const none = "—";
    const base = baseline?.summary();
    if (n === 0) {
      return [["Ticks drawn", "none yet", base ? String(base.ticks) : none]];
    }
    const per = (f: (s: TickSample) => number) => median(this.samples.map(f));
    const work = this.samples.every((s) => s.work)
      ? (f: (w: TickWork) => number) => per((s) => f(s.work!))
      : undefined;
    const rows: Array<[string, string, string]> = [
      [
        "Ticks drawn",
        String(this.ticks),
        base ? String(base.ticks) : "none yet",
      ],
      [
        "Geometry per tick",
        `${bytes(per((s) => s.pageBytes))} in ${count(
          per((s) => s.meshes),
          "mesh",
          "meshes",
        )}`,
        "none",
      ],
    ];
    if (this.setupMeshes > 0) {
      rows.push([
        "Once, at the start and end",
        `${bytes(this.setupBytes)} in ${count(this.setupMeshes, "mesh", "meshes")}`,
        none,
      ]);
    }
    const workRow = (
      name: string,
      calls: (w: TickWork) => number,
      size: (w: TickWork) => number,
      one: string,
      many: string,
    ): [string, string, string] => [
      name,
      work
        ? `${count(work(calls), one, many)}, ${bytes(work(size))}`
        : "can't tell",
      base?.work
        ? `${count(base.work(calls), one, many)}, ${bytes(base.work(size))}`
        : base
          ? "can't tell"
          : none,
    ];
    rows.push(
      workRow(
        "Engine's buffer writes",
        (w) => w.uploadCalls,
        (w) => w.uploadBytes,
        "write",
        "writes",
      ),
      workRow(
        "Engine's copies",
        (w) => w.copyCalls,
        (w) => w.copyBytes,
        "copy",
        "copies",
      ),
      workRow(
        "Buffers created",
        (w) => w.createdCount,
        (w) => w.createdBytes,
        "buffer",
        "buffers",
      ),
      [
        "Engine render, main thread",
        ms(per((s) => s.cpuMs)),
        base ? ms(base.cpuMs) : none,
      ],
      [
        "GPU time",
        this.gpuMs.length > 0 ? ms(median(this.gpuMs)) : "can't tell",
        base
          ? Number.isFinite(base.gpuMs)
            ? ms(base.gpuMs)
            : "can't tell"
          : none,
      ],
      ["Page's rebuild", ms(per((s) => s.pageMs)), none],
    );
    return rows;
  }
}

/**
 * The same counts for rendered ticks in which the page changed no geometry
 * (the camera orbiting, a marker's tint), the latest `size` of them: what
 * the engine does in a tick anyway, so a drag's counts can be read against it.
 */
export class Baseline {
  private readonly samples: Array<{
    tick: number;
    cpuMs: number;
    work: TickWork | undefined;
  }> = [];
  private readonly gpuMs: number[] = [];
  private lastGpuSamples = -1;

  constructor(private readonly size = 120) {}

  /** A rendered tick without an edit. */
  add(tick: number, cpuMs: number, work: TickWork | undefined): void {
    this.samples.push({ tick, cpuMs, work: work && { ...work } });
    if (this.samples.length > this.size) {
      this.samples.shift();
    }
  }

  /** A GPU time sample: kept when it is new and belongs to one of these ticks. */
  gpu(sample: { samples: number; tick: number; ms: number }): boolean {
    if (sample.samples === this.lastGpuSamples) {
      return false;
    }
    this.lastGpuSamples = sample.samples;
    if (
      !Number.isFinite(sample.ms) ||
      !this.samples.some((s) => s.tick === sample.tick)
    ) {
      return false;
    }
    this.gpuMs.push(sample.ms);
    if (this.gpuMs.length > this.size) {
      this.gpuMs.shift();
    }
    return true;
  }

  /** Medians, or undefined before any tick. */
  summary():
    | {
        ticks: number;
        cpuMs: number;
        gpuMs: number;
        work: ((f: (w: TickWork) => number) => number) | undefined;
      }
    | undefined {
    if (this.samples.length === 0) {
      return undefined;
    }
    return {
      ticks: this.samples.length,
      cpuMs: median(this.samples.map((s) => s.cpuMs)),
      gpuMs: median(this.gpuMs),
      work: this.samples.every((s) => s.work)
        ? (f) => median(this.samples.map((s) => f(s.work!)))
        : undefined,
    };
  }
}

/** The middle value (the lower of the two middle ones for an even count); NaN for none. */
export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return NaN;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[(sorted.length - 1) >> 1]!;
}

function count(n: number, one: string, many: string): string {
  const rounded = Math.round(n);
  return `${rounded.toLocaleString("en-US")} ${rounded === 1 ? one : many}`;
}

export function bytes(n: number): string {
  if (!Number.isFinite(n)) {
    return "can't tell";
  }
  if (n < 1024) {
    return `${Math.round(n)} B`;
  }
  if (n < 1024 * 1024) {
    return `${(n / 1024).toFixed(1)} KiB`;
  }
  return `${(n / 1024 / 1024).toFixed(2)} MiB`;
}

export function ms(n: number): string {
  return Number.isFinite(n) ? `${n.toFixed(2)} ms` : "can't tell";
}
