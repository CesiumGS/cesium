// The kernel host's seam for a host's own kernel (CS-1674): a kernel the host
// registers by name (`KernelHostOptions.kernels`) is loaded, asked and freed
// like SMLib, the engine holds no other, a name nobody registered is an error
// that lists the registered ones, and STEP requests find the kernel that reads
// STEP files. Fake kernels, in-process.
import { describe, expect, it } from "vitest";
import { boxBrep } from "../examples/brep-first-look/fixtures.ts";
import { KernelClient } from "../packages/core/src/brep/kernelClient.ts";
import type {
  KernelAdapter,
  KernelSolid,
} from "../packages/core/src/brep/kernelAdapter.ts";
import type { SolidRecipe } from "../packages/core/src/brep/kernelProtocol.ts";
import { loopback } from "./kernelLoopback.ts";

/** A fake solid that says when it was freed. */
function solid(log: string[], name: string): KernelSolid {
  let freed = false;
  return {
    delete: () => {
      if (!freed) {
        freed = true;
        log.push(`free ${name}`);
      }
    },
  };
}

/** A host's own kernel: it makes boxes, and reads STEP files when `readsStep`. */
function acme(log: string[], readsStep: boolean): KernelAdapter {
  const make = (name: string) => () => {
    log.push(`make ${name}`);
    return solid(log, name);
  };
  return {
    label: "Acme",
    readsStep,
    load: async () => {
      log.push("load");
      return {
        primitives: {
          box: make("box"),
          cylinder: make("cylinder"),
          sphere: make("sphere"),
          cone: make("cone"),
          torus: make("torus"),
        },
        place: (s) => s,
        tag: (s) => s,
        combine: (_operation, a, b) => {
          log.push("combine");
          b.delete();
          return a;
        },
        toForm: () => ({
          form: boxBrep(),
          faceTags: Int32Array.of(1, 1, 1, 1, 1, 1),
        }),
        ...(readsStep
          ? {
              importStep: () => [make("part")(), make("part")()],
              clone: make("clone"),
            }
          : {}),
        release: () => log.push("release"),
      };
    },
  };
}

const box: SolidRecipe = {
  type: "primitive",
  tag: 1,
  primitive: { kind: "box", origin: [0, 0, 0], size: [1, 1, 1] },
};

function clientFor(kernels: Record<string, KernelAdapter>) {
  let port: ReturnType<typeof loopback> | undefined;
  const client = new KernelClient({
    createWorker: () => (port = loopback({ kernels })),
  });
  return { client, port: () => port! };
}

describe("a kernel a host registers with the kernel host", () => {
  it("is loaded once, builds a recipe, and is freed and released", async () => {
    const log: string[] = [];
    const { client, port } = clientFor({ acme: acme(log, false) });
    const first = await client.evaluate("acme", box);
    await client.evaluate("acme", box);
    expect(first.result.form.faceSurface.length).toBeGreaterThan(0);
    expect(log.filter((entry) => entry === "load")).toHaveLength(1);
    expect(log.filter((entry) => entry === "make box")).toHaveLength(2);
    // Each evaluation frees the solid it made; releasing is the host's end.
    expect(log.filter((entry) => entry === "free box")).toHaveLength(2);
    port().host.dispose();
    expect(log).toContain("release");
    client.dispose();
  });

  it("names its label in a stage, and a boolean of primitives takes its combine", async () => {
    const log: string[] = [];
    const { client } = clientFor({ acme: acme(log, false) });
    const stages: string[] = [];
    await client.boolean(
      "acme",
      {
        operation: "union",
        a: { kind: "box", origin: [0, 0, 0], size: [1, 1, 1] },
        b: { kind: "sphere", center: [0, 0, 0], radius: 1 },
      },
      { onStage: (stage) => stages.push(stage) },
    );
    expect(stages).toContain("Loading Acme…");
    expect(stages).toContain("Acme: union…");
    expect(log).toContain("combine");
    client.dispose();
  });

  it("is the only kernel besides SMLib: an unregistered name lists the registered ones", async () => {
    const { client } = clientFor({ acme: acme([], false) });
    await expect(client.evaluate("occt", box)).rejects.toThrow(
      'no kernel is registered as "occt" (registered: smlib, acme)',
    );
    await expect(client.load("elsewhere")).rejects.toThrow(
      /no kernel is registered as "elsewhere"/,
    );
    client.dispose();
  });

  it("reads STEP files when it says it does, and the host picks the first that does", async () => {
    const log: string[] = [];
    const { client } = clientFor({ acme: acme(log, true) });
    const imported = await client.importStep(new Uint8Array(4));
    expect(imported.forms).toHaveLength(2);
    // The solids a STEP import makes are the host's to free.
    expect(log.filter((entry) => entry === "free part")).toHaveLength(2);
    const part = await client.registerStep(7, new Uint8Array(4), {
      kernel: "acme",
    });
    expect(part.part.solids).toBe(2);
    const step: SolidRecipe = {
      type: "step",
      tag: 1,
      step: 7,
    };
    await client.evaluate("acme", step);
    expect(log).toContain("make clone");
    client.dispose();
  });

  it("refuses STEP where no kernel reads it, and a recipe's step leaf on a kernel that can't", async () => {
    const { client } = clientFor({ acme: acme([], false) });
    await expect(client.importStep(new Uint8Array(4))).rejects.toThrow(
      "no registered kernel reads STEP files",
    );
    await expect(
      client.importStep(new Uint8Array(4), { kernel: "smlib" }),
    ).rejects.toThrow("SMLib can't read STEP files");
    await expect(
      client.evaluate("acme", { type: "step", tag: 1, step: 1 }),
    ).rejects.toThrow("Acme can't read STEP files");
    client.dispose();
  });
});
