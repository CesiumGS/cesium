// The kernel worker's `evaluate` request (docs/design/breps-and-geometry-queries.md, the CSG sample), in
// process over fake kernels that record their calls (the real ones are in
// test/data/csgKernels.test.ts): a recipe is folded left to right in each
// kernel's own way, leaves are made, placed and tagged in that order, every
// solid made is freed whether the request finishes, fails or is superseded,
// and the result carries the leaves' tags.
import { describe, expect, it } from "vitest";
import { boxBrep } from "../examples/brep-first-look/fixtures.ts";
import { KernelSession, STEP_NEEDS_OCCT } from "../examples/csg/evaluator.ts";
import {
  KernelCanceled,
  KernelClient,
} from "../packages/core/src/brep/kernelClient.ts";
import type {
  Placement,
  SolidRecipe,
} from "../packages/core/src/brep/kernelProtocol.ts";
import type { OcctKernel, OcctSolid } from "../examples/occt/occt.ts";
import type {
  SmlibKernel,
  SmlibSolid,
} from "../packages/core/src/brep/smlib.ts";
import { occtAdapter } from "../examples/occt/adapter.ts";
import { loopback } from "./kernelLoopback.ts";

/** A fake solid: named, recorded in the log when made and freed, idempotent to delete. */
class Log {
  readonly calls: string[] = [];
  private made = 0;
  readonly live = new Set<string>();
  solid(what: string) {
    const name = `${what}#${++this.made}`;
    this.live.add(name);
    this.calls.push(`make ${name}`);
    return {
      name,
      delete: () => {
        this.live.delete(name);
      },
    };
  }
}

type Fake = { name: string; delete(): void };

function fakeSmlib(log: Log, hooks: { failBoolean?: boolean } = {}) {
  const make = (what: string) => () => log.solid(what) as unknown as SmlibSolid;
  return {
    box: make("box"),
    cylinder: make("cylinder"),
    sphere: make("sphere"),
    cone: make("cone"),
    torus: make("torus"),
    place: (solid: Fake, placement: Placement) => {
      log.calls.push(`place ${solid.name} ${JSON.stringify(placement)}`);
      return solid;
    },
    tag: (solid: Fake, tag: number) => {
      log.calls.push(`tag ${solid.name} ${tag}`);
    },
    // Consumes b and changes a in place, as SMLib does.
    boolean: (operation: string, a: Fake, b: Fake) => {
      log.calls.push(`${operation} ${a.name} ${b.name}`);
      if (hooks.failBoolean) {
        a.delete();
        b.delete();
        throw new Error("SMLib: the boolean failed");
      }
      b.delete();
      return a;
    },
    toForm: (solid: Fake) => {
      log.calls.push(`convert ${solid.name}`);
      return { form: boxBrep(), faceTags: Int32Array.of(1, 2, 3, 3, 4, 2) };
    },
  } as unknown as SmlibKernel;
}

function fakeOcct(log: Log) {
  const make = (what: string) => () => log.solid(what) as unknown as OcctSolid;
  return {
    box: make("box"),
    cylinder: make("cylinder"),
    sphere: make("sphere"),
    cone: make("cone"),
    torus: make("torus"),
    // A new solid; the one given is deleted.
    place: (solid: Fake, placement: Placement) => {
      log.calls.push(`place ${solid.name} ${JSON.stringify(placement)}`);
      solid.delete();
      return log.solid("placed") as unknown as OcctSolid;
    },
    tag: (solid: Fake, tag: number) => {
      log.calls.push(`tag ${solid.name} ${tag}`);
      return solid;
    },
    // A new solid; the operands stay for the caller.
    boolean: (operation: string, a: Fake, b: Fake) => {
      log.calls.push(`${operation} ${a.name} ${b.name}`);
      return log.solid(operation) as unknown as OcctSolid;
    },
    toForm: (solid: Fake) => {
      log.calls.push(`convert ${solid.name}`);
      return { form: boxBrep(), faceTags: Int32Array.of(1, 2, 3, 3, 4, 2) };
    },
    // Two solids, so the part is a fuse.
    importStep: () => [
      log.solid("step") as unknown as OcctSolid,
      log.solid("step") as unknown as OcctSolid,
    ],
    clone: (solid: Fake) => {
      log.calls.push(`clone ${solid.name}`);
      return log.solid("clone") as unknown as OcctSolid;
    },
  } as unknown as OcctKernel;
}

function setup(log: Log, hooks?: { failBoolean?: boolean }) {
  return new KernelClient({
    createWorker: () =>
      loopback({
        loadSmlib: async () => fakeSmlib(log, hooks),
        kernels: { occt: occtAdapter(async () => fakeOcct(log)) },
      }),
  });
}

const box = (tag: number, placement?: Placement): SolidRecipe => ({
  type: "primitive",
  tag,
  primitive: { kind: "box", origin: [0, 0, 0], size: [1, 1, 1] },
  ...(placement ? { placement } : {}),
});

const recipe: SolidRecipe = {
  type: "boolean",
  operation: "difference",
  operands: [
    {
      type: "boolean",
      operation: "union",
      operands: [box(1), box(2, { translate: [1, 0, 0] })],
    },
    box(3),
    box(4, { rotate: [0, 90, 0] }),
  ],
};

describe("the kernel worker's evaluate request", () => {
  it("folds a recipe left to right in SMLib, in place, and frees everything", async () => {
    const log = new Log();
    const client = setup(log);
    const stages: string[] = [];
    const made = await client.evaluate("smlib", recipe, {
      onStage: (s) => stages.push(s),
    });
    expect(log.calls).toEqual([
      "make box#1",
      "tag box#1 1",
      "make box#2",
      'place box#2 {"translate":[1,0,0]}',
      "tag box#2 2",
      "union box#1 box#2",
      "make box#3",
      "tag box#3 3",
      "make box#4",
      'place box#4 {"rotate":[0,90,0]}',
      "tag box#4 4",
      "difference box#1 box#3",
      "difference box#1 box#4",
      "convert box#1",
    ]);
    expect(made.booleans).toBe(3);
    expect(made.kernelMs).toBeGreaterThanOrEqual(0);
    expect(Array.from(made.result.faceTags!)).toEqual([1, 2, 3, 3, 4, 2]);
    expect(stages.filter((s) => /\(\d of 3\)/.test(s))).toEqual([
      "SMLib: union (1 of 3)…",
      "SMLib: difference (2 of 3)…",
      "SMLib: difference (3 of 3)…",
    ]);
    expect(log.live.size).toBe(0);
    client.dispose();
  });

  it("keeps Open CASCADE's operands and results for the next evaluation, and frees them when the worker ends", async () => {
    const log = new Log();
    const client = setup(log);
    await client.evaluate("occt", recipe);
    // Each boolean reads its operands and leaves them; the next one reads the result.
    expect(log.calls.filter((c) => /^(union|difference)/.test(c))).toEqual([
      "union box#1 placed#3",
      "difference union#4 box#5",
      "difference difference#6 placed#8",
    ]);
    expect(log.calls.at(-1)).toMatch(/^convert difference#/);
    // The leaves and the folds are the cache's now.
    expect(log.live.size).toBeGreaterThan(0);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("makes a lone leaf and a one-operand node as themselves", async () => {
    const log = new Log();
    const client = setup(log);
    const made = await client.evaluate("smlib", {
      type: "boolean",
      operation: "intersection",
      operands: [box(5)],
    });
    expect(made.booleans).toBe(0);
    expect(log.calls).toEqual(["make box#1", "tag box#1 5", "convert box#1"]);
    expect(log.live.size).toBe(0);
    client.dispose();
  });

  it("rejects a node with no operands and a repeated tag before making anything", async () => {
    const log = new Log();
    const client = setup(log);
    await expect(
      client.evaluate("smlib", {
        type: "boolean",
        operation: "union",
        operands: [],
      }),
    ).rejects.toThrow(/no operands/);
    await expect(
      client.evaluate("smlib", {
        type: "boolean",
        operation: "union",
        operands: [box(1), box(1)],
      }),
    ).rejects.toThrow(/isn't unique/);
    await expect(client.evaluate("smlib", box(0))).rejects.toThrow(
      /isn't unique/,
    );
    expect(log.calls).toEqual([]);
    client.dispose();
  });

  it("frees what it holds when a boolean fails", async () => {
    const log = new Log();
    const client = setup(log, { failBoolean: true });
    await expect(client.evaluate("smlib", recipe)).rejects.toThrow(
      /the boolean failed/,
    );
    expect(log.live.size).toBe(0);
    client.dispose();
  });

  it("is superseded by the next evaluation, and frees what it made", async () => {
    const log = new Log();
    const client = setup(log);
    const first = client.evaluate("occt", recipe);
    const second = client.evaluate("occt", box(9));
    await expect(first).rejects.toBeInstanceOf(KernelCanceled);
    const made = await second;
    expect(made.booleans).toBe(0);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("stops at the next boolean when canceled part way, freeing the solids it holds", async () => {
    const log = new Log();
    const client = setup(log);
    let canceled = false;
    const first = client.evaluate("smlib", recipe, {
      onStage: (stage) => {
        if (!canceled && stage.includes("(1 of 3)")) {
          canceled = true;
          // A newer request cancels this one at its next stage (the worker is already past this one).
          void client.evaluate("smlib", box(8)).catch(() => undefined);
        }
      },
    });
    await expect(first).rejects.toBeInstanceOf(KernelCanceled);
    await new Promise((resolve) => setTimeout(resolve, 30));
    // The union's stage was past; the next stage stopped it before the last boolean and the conversion.
    expect(
      log.calls.filter((c) => c.startsWith("difference")).length,
    ).toBeLessThan(2);
    expect(log.calls.filter((c) => c.startsWith("convert box#1")).length).toBe(
      0,
    );
    expect(log.live.size).toBe(0);
    client.dispose();
  });
});

describe("STEP parts in the kernel worker", () => {
  const bytes = () => new TextEncoder().encode("ISO-10303-21;");
  const withStep: SolidRecipe = {
    type: "boolean",
    operation: "union",
    operands: [
      box(1),
      { type: "step", tag: 2, step: 5, placement: { translate: [0, 0, 1] } },
    ],
  };

  it("keeps an imported file as one centered part, and builds a recipe's step leaf from a copy of it", async () => {
    const log = new Log();
    const client = setup(log);
    const made = await client.registerStep(5, bytes());
    // Two solids are fused, then the part is centered (one placed solid is left).
    expect(log.calls.slice(0, 2)).toEqual(["make step#1", "make step#2"]);
    expect(log.calls).toContain("union step#1 step#2");
    expect(made.part.solids).toBe(2);
    expect(made.part.size.every((s) => s > 0)).toBe(true);
    const kept = [...log.live];
    expect(kept).toHaveLength(1);

    log.calls.length = 0;
    const result = await client.evaluate("occt", withStep);
    expect(result.booleans).toBe(1);
    // The part itself is only cloned; the clone is placed, then tagged.
    expect(log.calls).toContain(`clone ${kept[0]}`);
    expect(log.calls.some((c) => c.startsWith(`place ${kept[0]}`))).toBe(false);
    expect(log.calls.some((c) => /^tag placed#\d+ 2$/.test(c))).toBe(true);
    expect(log.live.has(kept[0]!)).toBe(true);

    await client.releaseStep(5);
    expect(log.live.size).toBe(0);
    client.dispose();
  });

  it("frees the part when the worker ends, and replaces one under the same key", async () => {
    const log = new Log();
    const client = setup(log);
    await client.registerStep(5, bytes());
    await client.registerStep(5, bytes());
    expect(log.live.size).toBe(1);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("says which part is missing, and frees what the recipe made", async () => {
    const log = new Log();
    const client = setup(log);
    await expect(client.evaluate("occt", withStep)).rejects.toThrow(
      /STEP part 5 isn't loaded/,
    );
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("refuses a step leaf in SMLib, before making anything", async () => {
    const log = new Log();
    const client = setup(log);
    await expect(client.evaluate("smlib", withStep)).rejects.toThrow(
      /can't read STEP files/,
    );
    expect(log.calls).toEqual([]);
    client.dispose();
  });

  it("is not superseded by evaluations, and the session refuses SMLib for a step leaf", async () => {
    const log = new Log();
    const client = setup(log);
    const registered = client.registerStep(5, bytes());
    const evaluated = client.evaluate("occt", box(1));
    await Promise.all([registered, evaluated]);
    // The part, and the box the evaluation keeps for the next one.
    expect(log.live.size).toBe(2);
    const session = new KernelSession({
      createWorker: () =>
        loopback({
          loadSmlib: async () => fakeSmlib(log),
          kernels: { occt: occtAdapter(async () => fakeOcct(log)) },
        }),
    });
    await expect(
      session.evaluate("smlib", withStep, { final: false }),
    ).rejects.toThrow(STEP_NEEDS_OCCT);
    session.dispose();
    client.dispose();
  });
});

describe("the kernel worker's solid cache (Open CASCADE)", () => {
  const booleansOf = (log: Log) =>
    log.calls.filter((c) => /^(union|difference|intersection) /.test(c));
  const union = (...operands: SolidRecipe[]): SolidRecipe => ({
    type: "boolean",
    operation: "union",
    operands,
  });
  const at = (tag: number, x: number) => box(tag, { translate: [x, 0, 0] });

  it("makes nothing again for a recipe it has made", async () => {
    const log = new Log();
    const client = setup(log);
    await client.evaluate("occt", recipe);
    log.calls.length = 0;
    // An equal recipe, not the same object.
    const again = await client.evaluate("occt", structuredClone(recipe));
    expect(again.booleans).toBe(3);
    expect(log.calls).toEqual([expect.stringMatching(/^convert /)]);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("makes again only the leaf an edit changed and the booleans above it", async () => {
    const log = new Log();
    const client = setup(log);
    await client.evaluate("occt", recipe);
    log.calls.length = 0;
    // The last operand of the difference moves: one boolean, on the fold of the others.
    const edited = structuredClone(recipe);
    (edited as { operands: SolidRecipe[] }).operands[2] = box(4, {
      rotate: [0, 45, 0],
    });
    await client.evaluate("occt", edited);
    expect(booleansOf(log)).toHaveLength(1);
    expect(log.calls.filter((c) => /^make (box|placed)/.test(c))).toHaveLength(
      2,
    );
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("folds what an edit changed last, so dragging one of many operands is one boolean", async () => {
    const log = new Log();
    const client = setup(log);
    const counts: number[] = [];
    for (const x of [0, 1, 2]) {
      log.calls.length = 0;
      // The second of four operands moves each time.
      await client.evaluate(
        "occt",
        union(at(1, 0), at(2, x), at(3, 5), at(4, 7)),
      );
      counts.push(booleansOf(log).length);
    }
    // The first makes all three; the second's changed operand goes last, behind three that are new to that fold; then one.
    expect(counts).toEqual([3, 3, 1]);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("keeps a difference's first operand first", async () => {
    const log = new Log();
    const client = setup(log);
    const difference = (...operands: SolidRecipe[]): SolidRecipe => ({
      type: "boolean",
      operation: "difference",
      operands,
    });
    await client.evaluate("occt", difference(at(1, 0), at(2, 1), at(3, 2)));
    log.calls.length = 0;
    await client.evaluate("occt", difference(at(1, 9), at(2, 1), at(3, 2)));
    // The base moved: it is still the first operand, so both cuts are made again.
    expect(booleansOf(log)).toHaveLength(2);
    expect(booleansOf(log)[0]).toMatch(/^difference /);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("forgets its solids when a STEP part is replaced", async () => {
    const log = new Log();
    const client = setup(log);
    const withPart: SolidRecipe = union(box(1), {
      type: "step",
      tag: 2,
      step: 5,
    });
    await client.registerStep(5, new TextEncoder().encode("ISO-10303-21;"));
    await client.evaluate("occt", withPart);
    await client.registerStep(5, new TextEncoder().encode("ISO-10303-21;"));
    log.calls.length = 0;
    await client.evaluate("occt", withPart);
    // The leaf is cloned again from the new part, and the union redone.
    expect(log.calls.some((c) => c.startsWith("clone "))).toBe(true);
    expect(booleansOf(log)).toHaveLength(1);
    client.dispose();
    expect(log.live.size).toBe(0);
  });

  it("reuses the faces it prepared for the GPU last time, at the same anchor", async () => {
    const log = new Log();
    const client = setup(log);
    for (const kernel of ["occt", "smlib"] as const) {
      const first = await client.evaluate(kernel, box(1), { prepare: true });
      expect(first.result.facesReused).toBe(0);
      // The fake kernels give the same box each time: every face is the last one's.
      const second = await client.evaluate(kernel, box(2), { prepare: true });
      expect(second.result.facesReused).toBe(6);
      expect(second.result.patches!.origin).toEqual(
        first.result.patches!.origin,
      );
    }
    client.dispose();
  });

  it("keeps nothing for SMLib, whose booleans consume their operands", async () => {
    const log = new Log();
    const client = setup(log);
    await client.evaluate("smlib", recipe);
    expect(log.live.size).toBe(0);
    log.calls.length = 0;
    await client.evaluate("smlib", recipe);
    expect(booleansOf(log)).toHaveLength(3);
    client.dispose();
  });
});
