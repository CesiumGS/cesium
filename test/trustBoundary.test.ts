// The trust boundary's invariants as classes (CS-1188,
// docs/design/trust-boundary.md): over values generated from every schema in
// the content-source seam's table (src/source/inlets.ts), with hostile and
// benign forms at random nodes (test/fixtures/boundary/generate.ts). The
// seam's own tests (test/sourceSeam.test.ts, "the trust boundary at every
// inlet") run the same invariants through a real SourceHost.
import v8 from "node:v8";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  BoundaryRefusal,
  RULES,
  copyIn,
  inlet,
  isInlet,
  messagesOf,
} from "../packages/core/src/boundary/copyIn.ts";
import {
  UNKNOWN,
  annotate,
  s,
  type InletSpec,
  type Parameter,
} from "../packages/core/src/boundary/schema.ts";
import {
  INLETS,
  MAX_BATCH_BYTES,
  MAX_PUSH_BYTES,
} from "../packages/core/src/source/inlets.ts";
import { RESOLVE } from "../packages/core/src/source/resolvers.ts";
import {
  ALIAS_BYTES,
  FORMS as FIRST_FORMS,
  MORE_FORMS,
  aliasing,
  canary,
  generate,
  leaked,
  model,
  pick,
  random,
  reads,
  rereads,
  scramble,
  speciesCalls,
  wrap,
  type Node,
} from "./fixtures/boundary/generate.ts";

/** Every form, CS-1188's first and those its fix round 1 added. */
const FORMS = [...FIRST_FORMS, ...MORE_FORMS];

/**
 * Every parameter of every inlet in the content-source seam's table, and
 * the resolver's (`defineResolver`'s result, CS-269), whose brands are a
 * credential and a URL.
 */
const TABLE = [...Object.values(INLETS), RESOLVE].flatMap((spec: InletSpec) =>
  spec.parameters.map((parameter: Parameter) => ({
    name: spec.name,
    spec,
    parameter,
    bytes: spec.outcome.bytes,
  })),
);

/** A test inlet's outcome: a throw, with a small budget. */
const TEST_OUTCOME = {
  bytes: 1024,
  refusal: "throw",
  afterEnd: "throw",
  apply: "the test's",
} as const;

/** `run`'s refusal, or undefined when it returned. */
function refusalOf(run: () => unknown): BoundaryRefusal | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    if (error instanceof BoundaryRefusal) {
      return error;
    }
    throw error;
  }
}

/**
 * Bytes the heap and array buffers hold now, after full collections, taken
 * until two in a row agree: V8 frees a dead array buffer's memory some
 * time after the collection that found it, so one reading can still count
 * a buffer (8 MiB here) that is already garbage, and another process's
 * load or a sweep's timing decides which. This test has caught that as a
 * 2 x 8 MiB overshoot of its bound about one run in three.
 */
function heldBytes(): number {
  v8.setFlagsFromString("--expose-gc");
  const gc = vm.runInNewContext("gc") as () => void;
  const read = () => {
    gc();
    gc();
    return (
      v8.getHeapStatistics().used_heap_size + process.memoryUsage().arrayBuffers
    );
  };
  let last = read();
  for (let i = 0; i < 20; i++) {
    const next = read();
    if (Math.abs(next - last) < 64 * 1024) {
      return Math.min(next, last);
    }
    last = next;
  }
  return last;
}

describe("the trust boundary (CS-1188): its invariants over generated values", () => {
  it("I1, no late reads: every node wrapped in a counting proxy is read once (its keys once, each key's descriptor once, never by [[Get]]), nothing is read after the call, and the copy equals the model taken before it, after the input changes", () => {
    let cases = 0;
    const benign = FORMS.filter((form) => form.expect === "accepted");
    speciesCalls.count = 0;
    for (const { name, parameter, bytes } of TABLE) {
      for (let seed = 0; seed < 60; seed++) {
        const r = random(
          seed * 7919 + name.length * 31 + parameter.name.length,
        );
        const { box, nodes } = generate(parameter.schema, r);
        if (nodes.length > 0 && r() < 0.6) {
          const node = pick(r, nodes);
          const forms = benign.filter((form) => form.applies(node));
          if (forms.length > 0) {
            pick(r, forms).apply(node, r, "benign");
          }
        }
        const before = model(box.value);
        const log = reads();
        const { wrapped, targets } = wrap(box.value, log);
        const copied = copyIn(
          parameter.schema,
          wrapped,
          name,
          parameter.name,
          bytes,
        );
        log.revoked = true;
        scramble(targets);
        const where = `${name} ${parameter.name}, seed ${seed}`;
        expect(model(copied), where).toEqual(before);
        expect(rereads(log), where).toEqual([]);
        expect(log.late, where).toEqual([]);
        cases++;
      }
    }
    expect(speciesCalls.count, "a species subclass's code ran").toBe(0);
    expect(cases).toBeGreaterThan(700);
  });

  it("refuses every hostile form at any node of any inlet's value and copies every benign one as it is; a refusal's text is one of messagesOf's, with no canary in its message or stack, and no cause", () => {
    const seen = new Map<string, number>();
    const wrong: string[] = [];
    speciesCalls.count = 0;
    for (const { name, spec, parameter, bytes } of TABLE) {
      const closed = messagesOf(spec);
      for (let seed = 0; seed < 120; seed++) {
        const r = random(
          seed * 104_729 + name.length * 17 + parameter.name.length,
        );
        const { box, nodes } = generate(parameter.schema, r);
        const candidates = nodes.flatMap((node) =>
          FORMS.filter((form) => form.applies(node)).map(
            (form) => [node, form] as const,
          ),
        );
        if (candidates.length === 0) {
          continue;
        }
        const [node, form] = pick(r, candidates) as readonly [
          Node,
          (typeof FORMS)[number],
        ];
        const bird = canary(r);
        form.apply(node, r, bird);
        seen.set(form.name, (seen.get(form.name) ?? 0) + 1);
        // The model of an accepted value, read before the copy.
        const expected =
          form.expect === "accepted" ? model(box.value) : undefined;
        let copied: unknown;
        const refusal = refusalOf(() => {
          copied = copyIn(
            parameter.schema,
            box.value,
            name,
            parameter.name,
            bytes,
          );
        });
        const where = `${name} ${parameter.name}, seed ${seed}: ${form.name}`;
        if ((refusal ? "refused" : "accepted") !== form.expect) {
          wrong.push(`${where}: ${refusal ? refusal.message : "accepted"}`);
          continue;
        }
        if (refusal) {
          expect(closed.has(refusal.message), refusal.message).toBe(true);
          expect(
            leaked(`${refusal.message}\n${refusal.stack ?? ""}`, [bird]),
            where,
          ).toEqual([]);
          expect(refusal.cause, where).toBeUndefined();
        } else {
          expect(model(copied), where).toEqual(expected);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(speciesCalls.count, "a species subclass's code ran").toBe(0);
    // Every form was tried, each more than once.
    expect(
      FORMS.filter((form) => (seen.get(form.name) ?? 0) < 3).map((f) => f.name),
    ).toEqual([]);
  });

  it("I2, bounded work: a forged length or count at any node is refused before any allocation sized by it", () => {
    const forged = FORMS.filter((form) =>
      /forged|proxy whose length/.test(form.name),
    );
    expect(forged.length).toBe(4);
    // Counts: every bounded number in the table, past its bound.
    const counts = [
      { schema: INLETS.featuresPut.parameters[0].schema, field: "count" },
      { schema: INLETS.pointsPut.parameters[0].schema, field: "count" },
      { schema: INLETS.customPut.parameters[0].schema, field: "count" },
    ];
    const start = heldBytes();
    let cases = 0;
    const accepted: string[] = [];
    for (const { name, parameter, bytes } of TABLE) {
      for (let seed = 0; seed < 80; seed++) {
        const r = random(seed * 15_485_863 + name.length);
        const { box, nodes } = generate(parameter.schema, r);
        const candidates = nodes.flatMap((node) =>
          forged
            .filter((form) => form.applies(node))
            .map((form) => [node, form] as const),
        );
        if (candidates.length === 0) {
          continue;
        }
        const [node, form] = pick(r, candidates);
        form.apply(node, r, "forged");
        const refusal = refusalOf(() =>
          copyIn(parameter.schema, box.value, name, parameter.name, bytes),
        );
        if (
          !refusal ||
          !["bound", "type", "unknown", "unreadable"].includes(refusal.rule)
        ) {
          accepted.push(`${name}, seed ${seed}: ${form.name}`);
        }
        cases++;
      }
    }
    for (const { schema, field } of counts) {
      for (const count of [2 ** 30, 2 ** 53, Number.MAX_VALUE]) {
        const { box } = generate(schema, random(count % 997));
        (box.value as Record<string, unknown>)[field] = count;
        const refusal = refusalOf(() =>
          copyIn(schema, box.value, "a sink", "batch", MAX_BATCH_BYTES),
        );
        expect(refusal?.rule).toBe("range");
        cases++;
      }
    }
    expect(accepted).toEqual([]);
    expect(cases).toBeGreaterThan(300);
    // Each forged length is 2³⁰ (8 GiB as float64): nothing near it was held.
    expect(heldBytes() - start).toBeLessThan(16 * 1024 * 1024);
  });

  it("I2, aliasing: one buffer at many entries, or many views over one buffer, can't multiply the bounds: every copy is charged to its inlet's byte budget, and a call past it is refused before any copy is allocated (CS-1188's fix round 1)", () => {
    // What it measures: bytes still held after the calls (heldBytes), not
    // the peak, which no clock here can reset. The peak is covered by
    // construction: the boundary allocates no copy until the whole value
    // was read and charged, so a refused call allocates none.
    const perInlet = new Map<string, number>();
    const wrong: string[] = [];
    const start = heldBytes();
    for (const { name, parameter, bytes } of TABLE) {
      const form = aliasing(bytes);
      for (let seed = 0; seed < 60 && (perInlet.get(name) ?? 0) < 3; seed++) {
        const r = random(seed * 2_147_483 + name.length * 13);
        const { box, nodes } = generate(parameter.schema, r);
        const candidates = nodes.filter((node) => form.applies(node));
        if (candidates.length === 0) {
          continue;
        }
        form.apply(pick(r, candidates), r, "alias");
        const refusal = refusalOf(() =>
          copyIn(parameter.schema, box.value, name, parameter.name, bytes),
        );
        if (refusal?.rule !== "bound") {
          wrong.push(`${name}, seed ${seed}: ${refusal?.message ?? "copied"}`);
        }
        perInlet.set(name, (perInlet.get(name) ?? 0) + 1);
      }
    }
    expect(wrong).toEqual([]);
    // Every inlet whose schema takes typed arrays in a container was tried.
    expect([...perInlet.keys()].sort()).toEqual([
      "CustomSink.put",
      "FeatureSink.put",
      "PointSink.put",
      "SourceHost.changed",
      "SourceJobs.submit",
    ]);
    expect(heldBytes() - start).toBeLessThan(2 * ALIAS_BYTES);
  });

  it("reads a typed array by the intrinsics taken at load: patched methods and getters on the prototypes run no code", () => {
    const proto = Object.getPrototypeOf(Uint8Array.prototype) as Record<
      PropertyKey,
      unknown
    >;
    const saved = {
      set: Object.getOwnPropertyDescriptor(proto, "set")!,
      slice: Object.getOwnPropertyDescriptor(proto, "slice")!,
      length: Object.getOwnPropertyDescriptor(proto, "length")!,
    };
    let ran = 0;
    try {
      Object.defineProperty(proto, "set", {
        value: () => void ran++,
        configurable: true,
      });
      Object.defineProperty(proto, "slice", {
        value: () => void ran++,
        configurable: true,
      });
      Object.defineProperty(proto, "length", {
        get: () => {
          ran++;
          return 0;
        },
        configurable: true,
      });
      const copied = copyIn<Float64Array>(
        s.typedArray(["Float64Array"], 8),
        Float64Array.of(1, 2, 3),
        "a test",
        "values",
        64,
      );
      expect(ran).toBe(0);
      Object.defineProperty(proto, "length", saved.length);
      expect([...copied]).toEqual([1, 2, 3]);
    } finally {
      Object.defineProperty(proto, "set", saved.set);
      Object.defineProperty(proto, "slice", saved.slice);
      Object.defineProperty(proto, "length", saved.length);
    }
  });

  it("an inlet's body sees copies only, reads no argument past its parameters, and is told apart from a bare function", () => {
    const seen: unknown[] = [];
    let extraRead = false;
    const extra = new Proxy(
      {},
      {
        ownKeys: () => {
          extraRead = true;
          return [];
        },
        get: () => {
          extraRead = true;
          return undefined;
        },
      },
    );
    const put = inlet(
      {
        name: "a test's put",
        parameters: [
          {
            name: "batch",
            schema: s.record({ names: s.array(s.string(), 4) }),
          },
        ],
        outcome: TEST_OUTCOME,
      },
      (batch: { names: string[] }) => {
        seen.push(batch);
        return batch.names.length;
      },
    );
    const names = ["a", "b"];
    const given = { names };
    expect(put(given, extra)).toBe(2);
    names.push("c");
    expect(seen[0]).toEqual({ names: ["a", "b"] });
    expect(seen[0]).not.toBe(given);
    expect(extraRead).toBe(false);
    expect(isInlet(put)).toBe(true);
    expect(isInlet(() => {})).toBe(false);
    // A refusal goes to `refused` when given, else throws.
    const quiet = inlet(
      {
        name: "a test's push",
        parameters: [{ name: "push", schema: s.record({ n: s.number() }) }],
        outcome: TEST_OUTCOME,
      },
      () => "copied",
      { refused: (refusal) => refusal.message },
    );
    expect(quiet({ n: "x" })).toBe("a test's push: push.n has the wrong type.");
    expect(() => put({ names: "x" })).toThrow(BoundaryRefusal);
  });

  it("an open tagged schema gives UNKNOWN for a value with no tag it knows, and refuses a known tag's malformed case", () => {
    const push = INLETS.changed.parameters[0].schema;
    for (const value of [
      null,
      "invalidate",
      5,
      [],
      {},
      { kind: 5 },
      { kind: "presence" },
    ]) {
      expect(copyIn(push, value, "p", "change", MAX_PUSH_BYTES)).toBe(UNKNOWN);
    }
    expect(
      refusalOf(() =>
        copyIn(
          push,
          { kind: "invalidate", keys: "t1" },
          "p",
          "change",
          MAX_PUSH_BYTES,
        ),
      )?.message,
    ).toBe("p: change.keys has the wrong type.");
  });

  it("a tagged case's byte share is the lesser of it and what the call has left, and what the case spends comes off the call: a case past its share is refused, one at its edge admitted, and what follows is charged against the rest", () => {
    // A root budget of 1000 bytes; the case's share is 100 (50 code units).
    const schema = s.record({
      part: s.tagged("kind", {
        small: annotate(
          s.record({ kind: s.literal("small"), text: s.string() }),
          { ...TEST_OUTCOME, bytes: 100 },
        ),
      }),
      after: s.string(),
    });
    const take = (part: number, after: number) =>
      refusalOf(() =>
        copyIn(
          schema,
          {
            part: { kind: "small", text: "x".repeat(part) },
            after: "y".repeat(after),
          },
          "t",
          "v",
          1000,
        ),
      )?.message;
    // The share's edge is admitted, a code unit past it is refused (the root's 1000 would take it).
    expect(take(50, 0)).toBeUndefined();
    expect(take(51, 0)).toBe("t: v.part.text is longer than its bound.");
    // What the case spent (100) is gone from the call: 450 units (900 bytes) fit after it, 451 don't.
    expect(take(50, 450)).toBeUndefined();
    expect(take(50, 451)).toBe("t: v.after is longer than its bound.");
    // A case that spends less gives the rest back.
    expect(take(10, 490)).toBeUndefined();
    expect(take(10, 491)).toBe("t: v.after is longer than its bound.");
  });

  it("messagesOf lists a closed set: every message an inlet makes is in it, each one an inlet, a schema path and a rule", () => {
    const rules = Object.values(RULES).join("|");
    const pattern = new RegExp(
      String.raw`^[A-Za-z.]+: [A-Za-z]+(?:\.[A-Za-z]+|\[\*\])* (?:${rules})\.$`,
    );
    let total = 0;
    for (const spec of Object.values(INLETS)) {
      const closed = messagesOf(spec);
      total += closed.size;
      for (const message of closed) {
        expect(message).toMatch(pattern);
      }
    }
    expect(total).toBeGreaterThan(200);
  });
});
