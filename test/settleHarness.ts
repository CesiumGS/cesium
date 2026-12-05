// The fault-injection harness for CS-1469's contract, "every asynchronous
// call settles" (stated once in `Engine`'s documentation): watch a call's
// promise, inject a fault (a worker that fails, a readback that throws, a
// device lost, a teardown mid-load), and check that every watched call
// settled within a stated bound. Hermetic: fake workers, the fake GPU of
// test/fakeGpu.ts, and Vitest's fake timers where the bound is time.
import { expect, vi } from "vitest";

/** A call being watched: whether it settled, and how. */
export interface Watched<T = unknown> {
  readonly name: string;
  readonly settled: boolean;
  /** Its value, once resolved. */
  readonly value?: T;
  /** Its reason, once rejected. */
  readonly error?: unknown;
  readonly outcome: "pending" | "resolved" | "rejected";
}

/** Watches `promise` (and handles its rejection, which the test reads). */
export function watch<T>(name: string, promise: Promise<T>): Watched<T> {
  const watched: {
    name: string;
    settled: boolean;
    value?: T;
    error?: unknown;
    outcome: Watched["outcome"];
  } = { name, settled: false, outcome: "pending" };
  promise.then(
    (value) => {
      watched.settled = true;
      watched.outcome = "resolved";
      watched.value = value;
    },
    (error: unknown) => {
      watched.settled = true;
      watched.outcome = "rejected";
      watched.error = error;
    },
  );
  return watched;
}

/**
 * Lets queued callbacks run: microtasks, and a few turns of the event loop
 * for promise chains that hop through one (`setImmediate` under real
 * timers; under fake timers, the macrotask queue Vitest drives).
 */
export async function flush(turns = 4): Promise<void> {
  for (let i = 0; i < turns; i++) {
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(0);
    } else {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
}

/**
 * Expects every watched call to have settled, after `within` (a step that
 * spends the bound: ticks run, or fake time advanced) and a flush. Fails
 * naming those still pending.
 */
export async function expectSettled(
  watched: readonly Watched[],
  within: () => unknown | Promise<unknown> = () => {},
): Promise<void> {
  await within();
  await flush();
  const pending = watched.filter((w) => !w.settled).map((w) => w.name);
  expect(pending, "calls still pending past their bound").toEqual([]);
}

/** Expects a watched call rejected with an `AbortError`, its message matching `message`. */
export function expectAborted(w: Watched, message?: RegExp): void {
  expect(w.outcome, w.name).toBe("rejected");
  expect((w.error as { name?: unknown }).name, w.name).toBe("AbortError");
  if (message) {
    expect(String((w.error as Error).message), w.name).toMatch(message);
  }
}

/** How a fake worker fails (`FaultWorker`). */
export type WorkerFault =
  /** Its script doesn't load: an `error` event with no message, after it starts. */
  | "fails-to-start"
  /** It takes a job, then an error escapes it: an `error` event with a message. */
  | "dies-mid-request"
  /** It takes a job, then sends a reply that can't be read: a `messageerror`. */
  | "unreadable-reply"
  /** It takes jobs and never answers, nor the watchdog's pings: stuck in one task. */
  | "silent"
  /** It answers every job at once with `{ ok: true, result: payload }`, and every ping. */
  | "answers";

/** Whether a message posted to a worker is a job (it carries an `id`). */
function isJob(message: unknown): message is { id: number; type: string } {
  return (
    typeof message === "object" &&
    message !== null &&
    typeof (message as { id?: unknown }).id === "number" &&
    typeof (message as { type?: unknown }).type === "string" &&
    (message as { type: string }).type !== "cancel"
  );
}

/**
 * A Web Worker stand-in that fails as `fault` says. Its events are
 * assigned handlers (`onmessage`, `onerror`, `onmessageerror`), as the
 * content pool wires them, and listeners (`addEventListener`), as the
 * worker groups' ports do. Events are sent in a microtask, as a browser
 * queues them, so none is sent from inside `postMessage`.
 */
export class FaultWorker {
  /** Every one made, in order (reset by the test). */
  static made: FaultWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessageerror: ((event: Event) => void) | null = null;
  readonly posted: unknown[] = [];
  terminated = false;
  private readonly listeners = new Map<string, Array<(event: never) => void>>();

  constructor(readonly fault: WorkerFault) {
    FaultWorker.made.push(this);
    if (fault === "fails-to-start") {
      queueMicrotask(() => this.error(undefined));
    }
  }

  /** A `Worker` class whose instances fail as `fault` says (for `vi.stubGlobal("Worker", …)`). */
  static as(fault: WorkerFault): typeof Worker {
    return class extends FaultWorker {
      constructor() {
        super(fault);
      }
    } as unknown as typeof Worker;
  }

  /** A `WorkerPool` start hook whose workers fail as `fault` says. */
  static start(fault: WorkerFault): (index: number) => Worker {
    return () => new FaultWorker(fault) as unknown as Worker;
  }

  postMessage(message: unknown): void {
    if (this.terminated) {
      return;
    }
    this.posted.push(message);
    const type = (message as { type?: unknown } | null)?.type;
    if (type === "watchdog:ping") {
      if (this.fault === "answers") {
        const seq = (message as { seq: number }).seq;
        this.send({ type: "watchdog:pong", seq });
      }
      return;
    }
    if (!isJob(message)) {
      return;
    }
    if (this.fault === "dies-mid-request") {
      queueMicrotask(() => this.error("Uncaught RangeError: out of range"));
    } else if (this.fault === "unreadable-reply") {
      queueMicrotask(() => this.dispatch("messageerror", new Event("x")));
    } else if (this.fault === "answers") {
      // Its result is what it was sent, less the job's own fields.
      const payload: Record<string, unknown> = { ...message };
      delete payload.id;
      delete payload.type;
      this.send({ id: message.id, ok: true, result: payload });
    }
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(type: string, listener: (event: never) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: never) => void): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((l) => l !== listener),
    );
  }

  /** The worker posts `data` to the page, in a microtask. */
  private send(data: unknown): void {
    queueMicrotask(() => this.dispatch("message", { data }));
  }

  /** An `error` event: with a message (an error escaped), or none (the script didn't load). */
  private error(message: string | undefined): void {
    const event = Object.assign(new Event("error", { cancelable: true }), {
      message,
    });
    this.dispatch("error", event);
  }

  private dispatch(type: string, event: unknown): void {
    if (this.terminated) {
      return;
    }
    const handler = (
      {
        message: this.onmessage,
        error: this.onerror,
        messageerror: this.onmessageerror,
      } as Record<string, ((event: never) => void) | null>
    )[type];
    handler?.(event as never);
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as never);
    }
  }
}

/** How a GPU readback fails (`faultReadbacks`). */
export type ReadbackFault =
  /** Its map rejects as a lost device's does (an `AbortError`). */
  | "map-aborted"
  /** Its map rejects with another error. */
  | "map-rejects"
  /** `mapAsync` throws on the call. */
  | "map-throws"
  /** It maps, then reading the mapped range throws. */
  | "read-throws";

/**
 * Makes the readback buffers `device` creates with a label `label` matches
 * fail as `fault` says, from now on. Returns how many it made.
 */
export function faultReadbacks(
  device: GPUDevice,
  label: (label: string) => boolean,
  fault: ReadbackFault,
): { readonly made: number } {
  const counts = { made: 0 };
  const create = device.createBuffer.bind(device);
  device.createBuffer = (descriptor: GPUBufferDescriptor) => {
    const buffer = create(descriptor);
    if (
      !(descriptor.usage & GPUBufferUsage.MAP_READ) ||
      !label(descriptor.label ?? "")
    ) {
      return buffer;
    }
    counts.made++;
    const patch = buffer as unknown as Record<string, unknown>;
    const failing = {
      mapAsync: () => {
        switch (fault) {
          case "map-aborted":
            return Promise.reject(
              new DOMException("Device is lost.", "AbortError"),
            );
          case "map-rejects":
            return Promise.reject(new Error("the map failed"));
          case "map-throws":
            throw new Error("mapAsync threw on the call");
          default:
            return Promise.resolve(undefined);
        }
      },
      getMappedRange: () => {
        if (fault === "read-throws") {
          throw new Error("the mapped range is gone");
        }
        return new ArrayBuffer(descriptor.size);
      },
      unmap: () => {},
      destroy: () => {},
    };
    // The fake's buffers are proxies over a function: wrap in another
    // proxy whose overrides win.
    return new Proxy(patch, {
      get: (target, key) =>
        key in failing
          ? (failing as Record<PropertyKey, unknown>)[key]
          : target[key as string],
    }) as unknown as GPUBuffer;
  };
  return counts;
}
