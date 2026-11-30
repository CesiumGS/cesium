// The pick query service's core (docs/design/pick-query-service.md,
// section 1; CS-1607): requests, their states and reasons, scheduling,
// bounds and latest wins, over a fake view and world. Each request settles
// exactly once, and only through the service.
import { describe, expect, it } from "vitest";
import type { CameraRecord } from "../packages/core/src/scene/Camera.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import {
  MAX_PENDING_PICKS,
  PICKS_PER_TICK,
  PickService,
  type PickView,
  type PickEncoder,
  type PickReadback,
  type PickWindowRequest,
  type RawPickWords,
  requestPick,
} from "../packages/core/src/scene/query/picks/pickService.ts";
import { PendingOperations } from "../packages/core/src/scene/pendingOperations.ts";

/** A world that names one hit, word 7, and counts its reads and containment. */
function fakeWorld() {
  const reads = { begun: 0, ended: 0 };
  const children: { dispose(): void }[] = [];
  const world = {
    destroyed: false,
    holdIds() {
      reads.begun++;
      let ended = false;
      return {
        end() {
          if (!ended) {
            ended = true;
            reads.ended++;
          }
        },
      };
    },
    contain(child: { dispose(): void }) {
      children.push(child);
      return () => children.splice(children.indexOf(child), 1);
    },
    slotOfWord: (word: number) =>
      word === 7 ? { slot: 3, feature: 0 } : undefined,
    identityAt: (slot: number, feature: number) => ({
      id: 70n,
      key: { kind: "named", name: "seven" },
      scope: "item",
      labels: {},
      name: "seven",
      draw: { index: slot, generation: 1 },
      local: feature,
      live: true,
    }),
    hasDraw: () => false,
    draws: { drawBatches: [] },
    /** Ends the world as `World.destroy` does: what it contains first. */
    end() {
      this.destroyed = true;
      for (const child of [...children].reverse()) {
        child.dispose();
      }
    },
  };
  return { world, reads, children };
}

function setup(options: { canPick?: boolean } = {}) {
  const reports: string[] = [];
  let wakes = 0;
  let tick = 10;
  const service = new PickService({
    canPick: () => options.canPick ?? true,
    report: (message) => void reports.push(message),
    wake: () => void wakes++,
    tick: () => tick,
  });
  const { world, reads, children } = fakeWorld();
  const view: PickView = {
    enabled: true,
    world: world as unknown as World,
    pickSlot: undefined,
  };
  const slot = service.attach(view);
  return {
    service,
    view,
    slot,
    world,
    reads,
    children,
    reports,
    wakes: () => wakes,
    nextTick: () => ++tick,
  };
}

const camera = { pose: { seconds: 5 } } as unknown as CameraRecord;
const hit = (word = 7): RawPickWords => ({
  word,
  depth: 0.5,
  sample: undefined,
  context: { cameraRecord: camera },
});

/** What a fake device handed over for one request, and the controls of its readback. */
interface Flight {
  request: PickWindowRequest;
  resolve(raw: RawPickWords): void;
  reject(error: unknown): void;
}

/** A device that queues what `encodePicks` is given, and answers when told. */
function fakeDevice() {
  const flights: Flight[] = [];
  const calls: PickWindowRequest[][] = [];
  const device: PickEncoder<PickView> = {
    encodePicks(_view, requests) {
      calls.push([...requests]);
      return requests.map((request): PickReadback => {
        let resolve!: Flight["resolve"];
        let reject!: Flight["reject"];
        const mapped = new Promise<RawPickWords>((ok, no) => {
          resolve = ok;
          reject = no;
        });
        flights.push({ request, resolve, reject });
        return { mapped };
      });
    },
  };
  return { device, flights, calls };
}

/** Lets promise callbacks run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Whether `promise` has settled, after the microtasks queued so far. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
  }
  return done;
}

describe("the registry of pending operations", () => {
  it("settles each operation once, and settles what is pending at the end", async () => {
    const ops = new PendingOperations<string>();
    const a = ops.open();
    const b = ops.open();
    expect(ops.size).toBe(2);
    expect(ops.settle(a.id, "first")).toBe(true);
    expect(ops.settle(a.id, "again")).toBe(false);
    expect(await a.promise).toBe("first");
    expect(ops.settleAll((id) => `ended ${id === b.id}`)).toBe(1);
    expect(await b.promise).toBe("ended true");
    expect(ops.size).toBe(0);
  });
});

describe("the pick query service", () => {
  it("queues a request, binds it to the tick that serves it and settles it from the raw words", async () => {
    const { service, view, slot, reads, wakes } = setup();
    const { device, flights, calls } = fakeDevice();
    const outcome = slot.request("pick", 4, 5);
    expect(wakes()).toBe(1);
    expect(service.wants(view)).toBe(true);
    expect(service.serve(view, device)).toBe(1);
    expect(calls[0]).toEqual([
      { id: flights[0]!.request.id, kind: "pick", x: 4, y: 5 },
    ]);
    // The read of draw IDs is held from binding to the readback's end.
    expect(reads).toEqual({ begun: 1, ended: 0 });
    expect(service.wants(view)).toBe(false);
    expect(await settled(outcome)).toBe(false);
    flights[0]!.resolve(hit());
    const answer = await outcome;
    expect(answer.reason).toBeUndefined();
    expect(answer.bound).toEqual({ tick: 10 });
    expect(answer.value).toMatchObject({ id: 70n, name: "seven", camera });
    expect(reads).toEqual({ begun: 1, ended: 1 });
    expect(service.pending).toBe(0);
    expect(service.inFlight).toBe(0);
  });

  it("answers nothing for a word that names no draw, and settles once", async () => {
    const { service, view, slot } = setup();
    const { device, flights } = fakeDevice();
    const outcome = slot.request("pick", 0, 0);
    service.serve(view, device);
    flights[0]!.resolve(hit(0));
    // A second report for the same readback changes nothing.
    flights[0]!.resolve(hit(7));
    flights[0]!.reject(new Error("late"));
    expect(await outcome).toEqual({
      value: undefined,
      reason: "nothing",
      bound: { tick: 10 },
    });
  });

  it("hands the device at most PICKS_PER_TICK a view a tick, oldest first", () => {
    const { service, view, slot, nextTick } = setup();
    const { device, calls } = fakeDevice();
    const all = Array.from({ length: PICKS_PER_TICK + 2 }, (_, i) =>
      slot.request("pick", i, 0),
    );
    expect(all).toHaveLength(6);
    expect(service.serve(view, device)).toBe(PICKS_PER_TICK);
    expect(calls[0]!.map((t) => t.x)).toEqual([0, 1, 2, 3]);
    nextTick();
    expect(service.serve(view, device)).toBe(2);
    expect(calls[1]!.map((t) => t.x)).toEqual([4, 5]);
    expect(service.serve(view, device)).toBe(0);
    expect(calls).toHaveLength(2);
  });

  it(`settles a pick past ${MAX_PENDING_PICKS} queued with "busy", at once`, async () => {
    const { slot } = setup();
    for (let i = 0; i < MAX_PENDING_PICKS; i++) {
      void slot.request("pick", i, 0);
    }
    const over = slot.request("pick", 0, 0);
    expect(await over).toEqual({
      value: undefined,
      reason: "busy",
      bound: undefined,
    });
  });

  it('settles at once with "unsupported" where the device can\'t pick, asking for no tick', async () => {
    const { service, view, slot, wakes } = setup({ canPick: false });
    const { device, calls } = fakeDevice();
    const outcome = slot.request("point", 1, 1);
    expect(await settled(outcome)).toBe(true);
    expect(await outcome).toEqual({
      value: undefined,
      reason: "unsupported",
      bound: undefined,
    });
    expect(wakes()).toBe(0);
    expect(service.wants(view)).toBe(false);
    expect(service.serve(view, device)).toBe(0);
    expect(calls).toEqual([]);
    // A view that no engine holds has no device to answer it either.
    expect((await requestPick(undefined, "pick", 0, 0)).reason).toBe(
      "unsupported",
    );
  });

  it('settles a disabled view\'s picks with "view-disabled", queued, in flight and new', async () => {
    const { service, view, slot, reads, reports } = setup();
    const { device, flights } = fakeDevice();
    const flying = slot.request("pick", 0, 0);
    service.serve(view, device);
    const queued = slot.request("pick", 1, 0);
    (view as { enabled: boolean }).enabled = false;
    slot.disabled();
    for (const outcome of [flying, queued]) {
      expect(await outcome).toMatchObject({ reason: "view-disabled" });
    }
    expect((await flying).bound).toEqual({ tick: 10 });
    expect((await queued).bound).toBeUndefined();
    expect((await slot.request("pick", 2, 0)).reason).toBe("view-disabled");
    // The late readback is dropped, and its read ends then.
    expect(reads.ended).toBe(0);
    flights[0]!.reject(new Error("late"));
    await flush();
    expect(reads.ended).toBe(1);
    expect(reports).toEqual([]);
    expect(service.inFlight).toBe(0);
  });

  it('settles a removed view\'s picks with "view-removed", and every pick after', async () => {
    const { service, view, slot, reads, children } = setup();
    const { device, flights } = fakeDevice();
    const flying = slot.request("pick", 0, 0);
    service.serve(view, device);
    const queued = slot.request("pick", 1, 0);
    service.detach(view);
    expect((await flying).reason).toBe("view-removed");
    expect((await queued).reason).toBe("view-removed");
    expect((await slot.request("pick", 2, 0)).reason).toBe("view-removed");
    // It no longer hears its world.
    expect(children).toHaveLength(0);
    flights[0]!.resolve(hit());
    await flush();
    expect(reads.ended).toBe(1);
  });

  it('settles everything with "engine-ended" when the engine ends, and every pick after', async () => {
    const { service, view, slot, reports } = setup();
    const { device, flights } = fakeDevice();
    const flying = slot.request("pick", 0, 0);
    service.serve(view, device);
    const queued = slot.request("pick", 1, 0);
    service.end();
    expect((await flying).reason).toBe("engine-ended");
    expect((await queued).reason).toBe("engine-ended");
    expect((await slot.request("pick", 2, 0)).reason).toBe("engine-ended");
    // The device's end aborts the map: nothing more is reported.
    flights[0]!.reject(
      new DOMException("The device was destroyed.", "AbortError"),
    );
    await flush();
    expect(reports).toEqual([]);
    expect(service.pending).toBe(0);
  });

  it('settles with "no-world" at the call, and when the world ends while a pick waits', async () => {
    const { service, view, slot, world } = setup();
    const { device } = fakeDevice();
    const flying = slot.request("pick", 0, 0);
    expect(service.serve(view, device)).toBe(1);
    const queued = slot.request("pick", 1, 0);
    world.end();
    expect((await queued).reason).toBe("no-world");
    expect((await flying).reason).toBe("no-world");
    expect((await slot.request("pick", 2, 0)).reason).toBe("no-world");
  });

  it("hears the world a request is bound in, when the view's world was swapped after the request was made", async () => {
    const { service, view, slot } = setup();
    const { device } = fakeDevice();
    const queued = slot.request("pick", 0, 0);
    // The view takes another world before its tick: the slot heard the first.
    const second = fakeWorld();
    (view as { world: World }).world = second.world as unknown as World;
    expect(service.serve(view, device)).toBe(1);
    second.world.end();
    expect((await queued).reason).toBe("no-world");
  });

  it('latest wins: a picker\'s new request settles the one before with "superseded", whatever its state', async () => {
    const { service, view, slot, reads } = setup();
    const { device, flights } = fakeDevice();
    const picker = slot.picker("pick");
    const queued = picker.at(0, 0);
    const second = picker.at(1, 0);
    expect(await queued).toEqual({
      value: undefined,
      reason: "superseded",
      bound: undefined,
    });
    service.serve(view, device);
    expect(flights[0]!.request.x).toBe(1);
    const third = picker.at(2, 0);
    expect((await second).reason).toBe("superseded");
    expect((await second).bound).toEqual({ tick: 10 });
    // The superseded readback maps later: dropped, and its read ends.
    flights[0]!.resolve(hit());
    await flush();
    expect(reads).toEqual({ begun: 1, ended: 1 });
    picker.dispose();
    expect((await third).reason).toBe("disposed");
    expect((await picker.at(3, 0)).reason).toBe("disposed");
    picker.dispose(); // a second dispose does nothing
    expect(service.pending).toBe(0);
    expect(service.wants(view)).toBe(false);
  });

  it('settles a failure once with "failed" and reports it once', async () => {
    const { service, view, slot, reports, reads } = setup();
    const { device, flights } = fakeDevice();
    const outcome = slot.request("pick", 0, 0);
    service.serve(view, device);
    flights[0]!.reject(new Error("the map was rejected"));
    flights[0]!.reject(new Error("again"));
    expect(await outcome).toEqual({
      value: undefined,
      reason: "failed",
      bound: { tick: 10 },
    });
    expect(reports).toEqual(["A pick failed: the map was rejected"]);
    expect(reads.ended).toBe(1);
  });

  it("fails a resolve that throws, and still ends its read", async () => {
    const { service, view, slot, reports, reads, world } = setup();
    const { device, flights } = fakeDevice();
    world.identityAt = () => {
      throw new Error("no identity");
    };
    const outcome = slot.request("pick", 0, 0);
    service.serve(view, device);
    flights[0]!.resolve(hit());
    expect((await outcome).reason).toBe("failed");
    expect(reports).toEqual(["A pick failed: no identity"]);
    expect(reads.ended).toBe(1);
  });

  it("fails every request of a tick whose encode throws, reporting each, and never throws itself", async () => {
    const { service, view, slot, reports, reads } = setup();
    const first = slot.request("pick", 0, 0);
    const second = slot.request("pick", 1, 0);
    const served = service.serve(view, {
      encodePicks() {
        throw new Error("the device is gone");
      },
    });
    expect(served).toBe(2);
    expect((await first).reason).toBe("failed");
    expect((await second).reason).toBe("failed");
    expect(reports).toEqual([
      "A pick failed: the device is gone",
      "A pick failed: the device is gone",
    ]);
    expect(reads).toEqual({ begun: 2, ended: 2 });
  });

  it("fails a request the device returned no readback for", async () => {
    const { service, view, slot, reports } = setup();
    const outcome = slot.request("pick", 0, 0);
    service.serve(view, { encodePicks: () => [] });
    expect((await outcome).reason).toBe("failed");
    expect(reports).toEqual(["A pick failed: the device encoded no readback"]);
  });

  it("binds nothing while the view is disabled, and skips a world that ended", async () => {
    const { service, view, slot, world } = setup();
    const { device, calls } = fakeDevice();
    const outcome = slot.request("pick", 0, 0);
    (view as { enabled: boolean }).enabled = false;
    expect(service.wants(view)).toBe(false);
    expect(service.serve(view, device)).toBe(0);
    (view as { enabled: boolean }).enabled = true;
    // Destroyed without a word to the slot (no containment): serving settles it.
    world.destroyed = true;
    expect(service.serve(view, device)).toBe(0);
    expect(calls).toEqual([]);
    expect((await outcome).reason).toBe("no-world");
  });
});
