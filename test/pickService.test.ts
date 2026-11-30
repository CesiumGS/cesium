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
  type RawPick,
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
const hit = (word = 7): RawPick => ({
  word,
  depth: 0.5,
  sample: undefined,
  context: { cameraRecord: camera },
});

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
  it("queues a request, binds it to the tick that takes it and settles it from the raw words", async () => {
    const { service, view, slot, reads, wakes } = setup();
    const outcome = slot.request("pick", 4, 5);
    expect(wakes()).toBe(1);
    expect(service.wants(view)).toBe(true);
    const [take] = service.take(view);
    expect(take).toMatchObject({ kind: "pick", x: 4, y: 5 });
    // The read of draw IDs is held from binding to the readback's end.
    expect(reads).toEqual({ begun: 1, ended: 0 });
    expect(service.wants(view)).toBe(false);
    take!.sink.mapping(take!.id);
    service.afterRender(); // mapping: not failed by the tick's end
    expect(await settled(outcome)).toBe(false);
    take!.sink.complete(take!.id, hit());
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
    const outcome = slot.request("pick", 0, 0);
    const [take] = service.take(view);
    take!.sink.mapping(take!.id);
    take!.sink.complete(take!.id, hit(0));
    // A second report for the same request changes nothing.
    take!.sink.complete(take!.id, hit(7));
    take!.sink.fail(take!.id, new Error("late"));
    expect(await outcome).toEqual({
      value: undefined,
      reason: "nothing",
      bound: { tick: 10 },
    });
  });

  it("hands the renderer at most PICKS_PER_TICK a view a tick, oldest first", () => {
    const { service, view, slot, nextTick } = setup();
    const all = Array.from({ length: PICKS_PER_TICK + 2 }, (_, i) =>
      slot.request("pick", i, 0),
    );
    expect(all).toHaveLength(6);
    const first = service.take(view, 100);
    expect(first.map((t) => t.x)).toEqual([0, 1, 2, 3]);
    nextTick();
    const second = service.take(view, 100);
    expect(second.map((t) => t.x)).toEqual([4, 5]);
    expect(service.take(view)).toEqual([]);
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
    const outcome = slot.request("point", 1, 1);
    expect(await settled(outcome)).toBe(true);
    expect(await outcome).toEqual({
      value: undefined,
      reason: "unsupported",
      bound: undefined,
    });
    expect(wakes()).toBe(0);
    expect(service.wants(view)).toBe(false);
    // A view that no engine holds has no device to answer it either.
    expect((await requestPick(undefined, "pick", 0, 0)).reason).toBe(
      "unsupported",
    );
  });

  it('settles a disabled view\'s picks with "view-disabled", queued, in flight and new', async () => {
    const { service, view, slot, reads, reports } = setup();
    const flying = slot.request("pick", 0, 0);
    const [take] = service.take(view);
    take!.sink.mapping(take!.id);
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
    take!.sink.fail(take!.id, new Error("late"));
    expect(reads.ended).toBe(1);
    expect(reports).toEqual([]);
    expect(service.inFlight).toBe(0);
  });

  it('settles a removed view\'s picks with "view-removed", and every pick after', async () => {
    const { service, view, slot, reads, children } = setup();
    const flying = slot.request("pick", 0, 0);
    const [take] = service.take(view);
    take!.sink.mapping(take!.id);
    const queued = slot.request("pick", 1, 0);
    service.detach(view);
    expect((await flying).reason).toBe("view-removed");
    expect((await queued).reason).toBe("view-removed");
    expect((await slot.request("pick", 2, 0)).reason).toBe("view-removed");
    // It no longer hears its world.
    expect(children).toHaveLength(0);
    take!.sink.complete(take!.id, hit());
    expect(reads.ended).toBe(1);
  });

  it('settles everything with "engine-ended" when the engine ends, and every pick after', async () => {
    const { service, view, slot, reports } = setup();
    const flying = slot.request("pick", 0, 0);
    const [take] = service.take(view);
    take!.sink.mapping(take!.id);
    const queued = slot.request("pick", 1, 0);
    service.end();
    expect((await flying).reason).toBe("engine-ended");
    expect((await queued).reason).toBe("engine-ended");
    expect((await slot.request("pick", 2, 0)).reason).toBe("engine-ended");
    // The device's end aborts the map: nothing more is reported.
    take!.sink.fail(
      take!.id,
      new DOMException("The device was destroyed.", "AbortError"),
    );
    expect(reports).toEqual([]);
    expect(service.pending).toBe(0);
  });

  it('settles with "no-world" at the call, and when the world ends while a pick waits', async () => {
    const { service, view, slot, world } = setup();
    const flying = slot.request("pick", 0, 0);
    expect(service.take(view, 1)).toHaveLength(1);
    const queued = slot.request("pick", 1, 0);
    world.end();
    expect((await queued).reason).toBe("no-world");
    expect((await flying).reason).toBe("no-world");
    expect((await slot.request("pick", 2, 0)).reason).toBe("no-world");
  });

  it('latest wins: a picker\'s new request settles the one before with "superseded", whatever its state', async () => {
    const { service, view, slot, reads } = setup();
    const picker = slot.picker("pick");
    const queued = picker.at(0, 0);
    const second = picker.at(1, 0);
    expect(await queued).toEqual({
      value: undefined,
      reason: "superseded",
      bound: undefined,
    });
    const [take] = service.take(view);
    expect(take!.x).toBe(1);
    take!.sink.mapping(take!.id);
    const third = picker.at(2, 0);
    expect((await second).reason).toBe("superseded");
    expect((await second).bound).toEqual({ tick: 10 });
    // The superseded readback maps later: dropped, and its read ends.
    take!.sink.complete(take!.id, hit());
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
    const outcome = slot.request("pick", 0, 0);
    const [take] = service.take(view);
    take!.sink.mapping(take!.id);
    take!.sink.fail(take!.id, new Error("the map was rejected"));
    take!.sink.fail(take!.id, new Error("again"));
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
    world.identityAt = () => {
      throw new Error("no identity");
    };
    const outcome = slot.request("pick", 0, 0);
    const [take] = service.take(view);
    take!.sink.mapping(take!.id);
    take!.sink.complete(take!.id, hit());
    expect((await outcome).reason).toBe("failed");
    expect(reports).toEqual(["A pick failed: no identity"]);
    expect(reads.ended).toBe(1);
  });

  it("fails a request a render took whose readback never began", async () => {
    const { service, view, slot, reports, reads } = setup();
    const outcome = slot.request("pick", 0, 0);
    service.take(view);
    service.afterRender();
    expect((await outcome).reason).toBe("failed");
    expect(reports).toEqual([
      "A pick failed: its tick ended before its readback began",
    ]);
    expect(reads.ended).toBe(1);
  });

  it("binds nothing while the view is disabled, and skips a world that ended", async () => {
    const { service, view, slot, world } = setup();
    const outcome = slot.request("pick", 0, 0);
    (view as { enabled: boolean }).enabled = false;
    expect(service.wants(view)).toBe(false);
    expect(service.take(view)).toEqual([]);
    (view as { enabled: boolean }).enabled = true;
    // Destroyed without a word to the slot (no containment): take settles it.
    world.destroyed = true;
    expect(service.take(view)).toEqual([]);
    expect((await outcome).reason).toBe("no-world");
  });
});
