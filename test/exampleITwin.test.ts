// Dyno's iTwin loader for examples (CS-1746): the share key is read when a
// load starts, the iModel is added to the example's viewer, and a failure
// names its reason without the key in it. The key here is a canary, never a
// real one; the platform is a fake.
import { describe, expect, it, vi } from "vitest";
import {
  classifyITwinFailure,
  createExampleITwin,
} from "../bench/suite/exampleITwin.ts";
import type { ExampleITwinError } from "../examples/types.ts";

const KEY = "canary-itwin-share-key-0123456789";
const IMODEL = "00000000-0000-4000-8000-000000000000";

function loader(
  resolve: (id: string, options: { shareKey?: string }) => Promise<unknown>,
  key: string | null = KEY,
) {
  const addTileset = vi.fn(async (url: string) => ({ url }));
  const itwin = createExampleITwin({
    viewer: { addTileset } as never,
    shareKey: () => key ?? undefined,
    resolve: resolve as never,
  });
  return { itwin, addTileset };
}

async function failureOf(
  promise: Promise<unknown>,
): Promise<ExampleITwinError> {
  try {
    await promise;
  } catch (error) {
    return error as ExampleITwinError;
  }
  throw new Error("expected a rejection");
}

describe("createExampleITwin", () => {
  it("resolves the export with the key and adds it to the viewer", async () => {
    const asked: Array<[string, string | undefined]> = [];
    const { itwin, addTileset } = loader(async (id, options) => {
      asked.push([id, options.shareKey]);
      return { url: "https://exports.test/tileset.json" };
    });
    const tileset = await itwin.addIModel(IMODEL, {
      maximumScreenSpaceError: 8,
    });
    expect(asked).toEqual([[IMODEL, KEY]]);
    expect(addTileset).toHaveBeenCalledWith(
      "https://exports.test/tileset.json",
      {
        maximumScreenSpaceError: 8,
      },
    );
    expect(tileset).toEqual({ url: "https://exports.test/tileset.json" });
  });

  it("says there is no key, without asking the platform", async () => {
    const resolve = vi.fn();
    const { itwin } = loader(resolve, null);
    const e = await failureOf(itwin.addIModel(IMODEL));
    expect(e.reason).toBe("no-key");
    expect(e.message).toMatch(/no iTwin share key/);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("reads the key when the load starts, not when the loader is made", async () => {
    let key = undefined as string | undefined;
    const resolve = vi.fn(async () => ({ url: "https://exports.test/t.json" }));
    const addTileset = vi.fn(async () => ({}));
    const itwin = createExampleITwin({
      viewer: { addTileset } as never,
      shareKey: () => key,
      resolve: resolve as never,
    });
    expect((await failureOf(itwin.addIModel(IMODEL))).reason).toBe("no-key");
    key = KEY;
    await itwin.addIModel(IMODEL);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, "refused"],
    [403, "refused"],
    [404, "not-found"],
    [500, "unavailable"],
  ] as const)("names HTTP %i as %s", async (status, reason) => {
    const { itwin } = loader(async () => {
      throw new Error(`iTwin mesh export: request failed (${status})`);
    });
    const e = await failureOf(itwin.addIModel(IMODEL));
    expect(e.reason).toBe(reason);
    expect(e.status).toBe(status);
    expect(e.message).not.toContain(KEY);
  });

  it("names a request with no readable answer (a refused key looks like this in a browser)", async () => {
    for (const thrown of [
      new TypeError("Failed to fetch"),
      Object.assign(new Error("network error"), {
        failure: { kind: "network" },
      }),
    ]) {
      const { itwin } = loader(async () => {
        throw thrown;
      });
      const e = await failureOf(itwin.addIModel(IMODEL));
      expect(e.reason).toBe("no-answer");
      expect(e.status).toBeUndefined();
      expect(e.message).not.toContain(KEY);
    }
  });

  it("names an iModel with no complete export", async () => {
    for (const text of [
      "iTwin mesh export: no complete 3D Tiles export yet",
      "iTwin mesh export: every export of this iModel is invalid",
    ]) {
      const { itwin } = loader(async () => {
        throw new Error(text);
      });
      expect((await failureOf(itwin.addIModel(IMODEL))).reason).toBe(
        "no-export",
      );
    }
  });

  it("keeps the key out of an error it doesn't know", async () => {
    const { itwin } = loader(async () => {
      throw new Error(`export lookup broke with Basic ${KEY}`);
    });
    const e = await failureOf(itwin.addIModel(IMODEL));
    expect(e.reason).toBe("unavailable");
    expect(e.message).not.toContain(KEY);
    expect(e.message).toContain("[redacted]");
  });

  it("scrubs a key longer than the cut before it cuts the text", async () => {
    const LONG = `canary-long-itwin-key-${"x".repeat(200)}-end`;
    const { itwin } = loader(async () => {
      throw new Error(`lookup broke: Basic ${LONG}`);
    }, LONG);
    const e = await failureOf(itwin.addIModel(IMODEL));
    expect(e.reason).toBe("unavailable");
    expect(e.message).not.toContain("canary-long");
    expect(e.message).not.toContain("xxxxxxxxxx");
    expect(e.message).toContain("[redacted]");
  });

  it("names a tileset the viewer refuses, with no key in it", async () => {
    const itwin = createExampleITwin({
      viewer: {
        addTileset: async () => {
          throw new Error(`content failed with ${KEY}`);
        },
      } as never,
      shareKey: () => KEY,
      resolve: (async () => ({ url: "https://exports.test/t.json" })) as never,
    });
    const e = await failureOf(itwin.addIModel(IMODEL));
    expect(e.reason).toBe("unavailable");
    expect(e.message).not.toContain(KEY);
  });

  it("holds the key in no property of the loader", () => {
    const { itwin } = loader(async () => ({ url: "https://exports.test/t" }));
    expect(JSON.stringify(itwin)).not.toContain(KEY);
    expect(Object.isFrozen(itwin)).toBe(true);
  });
});

describe("classifyITwinFailure", () => {
  it("passes an error already classified through", () => {
    const e = Object.assign(new Error("x"), {
      name: "ExampleITwinError",
      reason: "refused",
    });
    expect(classifyITwinFailure(e, KEY)).toBe(e);
  });
});
