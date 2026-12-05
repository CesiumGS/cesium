// Dyno's ion loader for examples (CS-1750): the account's token first, the
// evaluation token after a 401 or 404, a failure reported once it is final,
// and no token in what the example gets. The ion package is a fake: each
// asset asks "may this token have it?", and a refusal reads as ion's own
// error. The tokens are canaries, never real ones.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createExampleIon,
  exampleIonContext,
  type ExampleIonRole,
} from "../bench/suite/exampleIon.ts";
import { FetchError } from "../packages/core/src/io/fetchFailure.ts";
import { contentFailed } from "../packages/ui/src/viewerGlobe.ts";

const ACCOUNT = "canary-account-token-without-the-assets";
const EVALUATION = "canary-evaluation-token-with-the-assets";

/** What each fake ion asked, as [asset, token]. */
const asked: Array<[number, string]> = [];
/** How a token is answered: undefined for the asset, or the failure. */
let answer: (
  asset: number,
  token: string,
) => "ok" | 401 | 404 | 500 | "network";

function endpoint(asset: number, token: string | undefined): void {
  asked.push([asset, token ?? ""]);
  const result = answer(asset, token ?? "");
  if (result === "ok") {
    return;
  }
  throw result === "network"
    ? new FetchError({ kind: "network" }, `ion asset ${asset}: network error`)
    : new FetchError(
        { kind: "http", status: result, source: "endpoint" },
        `ion asset ${asset}: endpoint request failed (${result})`,
      );
}

vi.mock("../packages/ion/src/index.ts", () => ({
  resolveIonAsset: async (
    asset: number,
    options: { accessToken?: string } = {},
  ) => {
    endpoint(asset, options.accessToken);
    return {
      url: `https://assets.test/${asset}/tileset.json`,
      headers: { Authorization: "Bearer asset-canary" },
      attributions: [{ html: "credit", collapsible: false }],
    };
  },
  BingImagery: {
    fromIon: async (asset: number, options: { accessToken?: string } = {}) => {
      endpoint(asset, options.accessToken);
      return { bing: asset };
    },
  },
}));

/** Built-in prototypes, which hold nothing of the host's: not walked. */
const INTRINSIC = new Set<unknown>([
  Object.prototype,
  Function.prototype,
  Array.prototype,
  Promise.prototype,
  Map.prototype,
  Set.prototype,
  Error.prototype,
  FetchError.prototype,
  null,
]);

/**
 * Every text an example can reach from `root`: strings, each property's
 * value (own properties, enumerable or not, and getters, read), each
 * function's source and what a plain call of it returns or throws, a
 * promise's value or reason, a non-built-in prototype's properties (getters
 * called on the instance), and the entries of a Map or Set.
 * An error's message, stack, cause and own fields are its own properties.
 */
async function reachable(root: unknown): Promise<string[]> {
  const texts: string[] = [];
  const seen = new Set<unknown>();
  const walk = async (value: unknown, depth: number): Promise<void> => {
    if (typeof value === "string") {
      texts.push(value);
      return;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      texts.push(String(value));
      return;
    }
    if (
      (typeof value !== "object" && typeof value !== "function") ||
      value === null ||
      seen.has(value) ||
      depth > 8
    ) {
      return;
    }
    seen.add(value);
    if (value instanceof Promise) {
      await walk(
        await value.then(
          (v: unknown) => v,
          (e: unknown) => e,
        ),
        depth + 1,
      );
      return;
    }
    if (typeof value === "function") {
      texts.push(Function.prototype.toString.call(value));
      let result: unknown;
      try {
        result = (value as () => unknown)();
      } catch (thrown) {
        result = thrown;
      }
      await walk(result, depth + 1);
    }
    // The value's own properties, then each non-built-in prototype's, with
    // getters called on the value itself, so one that reads a #private field
    // answers.
    let holder: object | null = value;
    while (holder !== null && !INTRINSIC.has(holder)) {
      for (const key of Reflect.ownKeys(holder)) {
        texts.push(String(key));
        const descriptor = Reflect.getOwnPropertyDescriptor(holder, key)!;
        let child: unknown = descriptor.value;
        if (descriptor.get) {
          try {
            child = descriptor.get.call(value);
          } catch (thrown) {
            child = thrown;
          }
        }
        await walk(child, depth + 1);
      }
      holder = Reflect.getPrototypeOf(holder);
    }
    if (value instanceof Map) {
      for (const [k, v] of value) {
        await walk(k, depth + 1);
        await walk(v, depth + 1);
      }
    } else if (value instanceof Set) {
      for (const v of value) {
        await walk(v, depth + 1);
      }
    }
  };
  await walk(root, 0);
  return texts;
}

const failed: Array<[ExampleIonRole, unknown]> = [];
const loaded: Array<[ExampleIonRole, string]> = [];

const loader = (
  options: {
    token?: string;
    evaluationToken?: string;
    evaluationMissing?: string;
  } = { token: ACCOUNT, evaluationToken: EVALUATION },
) =>
  createExampleIon({
    ...options,
    onFailed: (role, error) => failed.push([role, error]),
    onLoaded: (role, use) => loaded.push([role, use]),
  });

beforeEach(() => {
  asked.length = 0;
  failed.length = 0;
  loaded.length = 0;
  answer = (_asset, token) => (token === EVALUATION ? "ok" : 401);
});

describe("the example's ion loader", () => {
  it("asks the account's token once, and reports nothing, when the account reaches the assets", async () => {
    answer = (_asset, token) => (token === ACCOUNT ? "ok" : 401);
    const ion = loader();
    await expect(ion.terrain(1)).resolves.toMatchObject({
      url: "https://assets.test/1/tileset.json",
    });
    await expect(ion.imagery(2)).resolves.toEqual({ bing: 2 });
    expect(asked).toEqual([
      [1, ACCOUNT],
      [2, ACCOUNT],
    ]);
    expect(loaded).toEqual([
      ["terrain", "account"],
      ["imagery", "account"],
    ]);
    expect(failed).toEqual([]);
  });

  it.each([401, 404] as const)(
    "retries with the evaluation token after a %i, and reports nothing",
    async (status) => {
      answer = (_asset, token) => (token === EVALUATION ? "ok" : status);
      const ion = loader();
      await ion.terrain(1);
      await ion.imagery(2);
      expect(asked).toEqual([
        [1, ACCOUNT],
        [1, EVALUATION],
        [2, ACCOUNT],
        [2, EVALUATION],
      ]);
      expect(loaded).toEqual([
        ["terrain", "evaluation"],
        ["imagery", "evaluation"],
      ]);
      expect(failed).toEqual([]);
    },
  );

  it("reports a final failure with its role, and rejects with ion's own error", async () => {
    answer = () => 401;
    const ion = loader();
    const terrain = await ion.terrain(1).catch((e: unknown) => e);
    const imagery = await ion.imagery(2).catch((e: unknown) => e);
    expect(terrain).toBeInstanceOf(Error);
    expect((terrain as Error).message).toBe(
      "ion asset 1: endpoint request failed (401)",
    );
    expect((imagery as Error).message).toBe(
      "ion asset 2: endpoint request failed (401)",
    );
    expect(failed.map(([role]) => role)).toEqual(["terrain", "imagery"]);
    expect(failed[0]?.[1]).toBe(terrain);
    expect(loaded).toEqual([]);
    // Each asked the account's token, then the evaluation token, and no more.
    expect(asked).toEqual([
      [1, ACCOUNT],
      [1, EVALUATION],
      [2, ACCOUNT],
      [2, EVALUATION],
    ]);
  });

  it("doesn't retry a network failure or a 500", async () => {
    answer = () => "network";
    await expect(loader().terrain(1)).rejects.toThrow("network error");
    answer = () => 500;
    await expect(loader().imagery(2)).rejects.toThrow("(500)");
    expect(asked).toEqual([
      [1, ACCOUNT],
      [2, ACCOUNT],
    ]);
    expect(failed.map(([role]) => role)).toEqual(["terrain", "imagery"]);
  });

  it("says why there is no retry when there is no evaluation token", async () => {
    answer = () => 401;
    const ion = loader({
      token: ACCOUNT,
      evaluationMissing: "the evaluation token isn't available",
    });
    await expect(ion.terrain(1)).rejects.toThrow(
      /\(401\); the evaluation token isn't available/,
    );
    expect(asked).toEqual([[1, ACCOUNT]]);
    expect(failed.map(([role]) => role)).toEqual(["terrain"]);
  });

  it("asks once with no retry when the token is the evaluation token", async () => {
    answer = () => 404;
    const ion = loader({ token: EVALUATION, evaluationToken: EVALUATION });
    await expect(ion.terrain(1)).rejects.toThrow("(404)");
    expect(asked).toEqual([[1, EVALUATION]]);
  });

  it("asks with ion's default, and never the evaluation token, with no token of its own", async () => {
    answer = () => 401;
    const ion = loader({ evaluationToken: EVALUATION });
    await expect(ion.imagery(2)).rejects.toThrow("(401)");
    expect(asked).toEqual([[2, ""]]);
    expect(failed.map(([role]) => role)).toEqual(["imagery"]);
  });

  it("holds no token in what it hands back or in a failure, the whole error included", async () => {
    const ion = loader();
    const ok = await ion.terrain(1);
    answer = () => 404;
    const error = await ion.imagery(2).catch((e: unknown) => e);
    answer = () => 401;
    const denied = await ion.terrain(1).catch((e: unknown) => e);
    answer = () => "network";
    const unreachable = await ion.terrain(1).catch((e: unknown) => e);
    // Each error whole: message, stack, `cause` and its own fields
    // (FetchError's `failure`), not the message alone.
    expect(error).toBeInstanceOf(Error);
    expect(denied).toBeInstanceOf(Error);
    const texts = await reachable([ok, error, denied, unreachable, ion]);
    expect(texts).toContain("ion asset 2: endpoint request failed (404)");
    const text = texts.join("\n");
    expect(text).not.toContain(ACCOUNT);
    expect(text).not.toContain(EVALUATION);
    expect(Object.keys(ion).sort()).toEqual(["imagery", "terrain"]);
  });
});

describe("the context's ion fields", () => {
  const context = (options: { token?: string; evaluationToken?: string }) =>
    exampleIonContext({ ...options, onFailed: () => undefined });

  it("hold no token: nothing an example reaches through them holds one", async () => {
    // Every load fails, so a plain call of the loader's methods reaches
    // ion's errors too.
    answer = () => 401;
    const fields = context({ token: ACCOUNT, evaluationToken: EVALUATION });
    expect(Object.keys(fields).sort()).toEqual([
      "hasIonToken",
      "ion",
      "scrubIonText",
    ]);
    const texts = await reachable(fields);
    // The walk reached the loader's failures and the scrub's output.
    expect(texts.some((t) => t.includes("endpoint request failed"))).toBe(true);
    expect(texts).toContain("undefined");
    const text = texts.join("\n");
    expect(text).not.toContain(ACCOUNT);
    expect(text).not.toContain(EVALUATION);
    expect(Object.isFrozen(fields)).toBe(true);
  });

  it("walks a getter that reads a private field, and a Map's and Set's entries", async () => {
    const canary = "canary-token-0123456789";
    class Holder {
      #secret = canary;
      get token(): string {
        return this.#secret;
      }
    }
    expect((await reachable(new Holder())).join("\n")).toContain(canary);
    expect((await reachable(new Map([["k", canary]]))).join("\n")).toContain(
      canary,
    );
    expect((await reachable(new Map([[canary, 1]]))).join("\n")).toContain(
      canary,
    );
    expect((await reachable(new Set([canary]))).join("\n")).toContain(canary);
  });

  it("say whether the person has a token of their own", () => {
    expect(context({ token: ACCOUNT }).hasIonToken).toBe(true);
    expect(context({ evaluationToken: EVALUATION }).hasIonToken).toBe(false);
    expect(context({ token: "" }).hasIonToken).toBe(false);
  });

  it("scrub both tokens out of a message, and leave short text alone", () => {
    const { scrubIonText } = context({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
    });
    expect(
      scrubIonText(`refused ${ACCOUNT}, then ${EVALUATION}; ${ACCOUNT}`),
    ).toBe("refused [redacted], then [redacted]; [redacted]");
    expect(scrubIonText("no token here")).toBe("no token here");
    const short = context({ token: "abc" });
    expect(short.scrubIonText("abc abc")).toBe("abc abc");
  });
});

describe("the Viewer's warning for a failed example load", () => {
  /** What `contentFailed` needs of a Viewer, recording what it emits. */
  function fakeViewer() {
    const emitted: Array<{ role?: string; reason?: string; message: string }> =
      [];
    const viewer = {
      events: {
        emit: (_name: string, warning: (typeof emitted)[number]) =>
          emitted.push(warning),
      },
      state: {
        destroyed: false,
        contentFailed: new Set<string>(),
        warningList: [] as unknown[],
        warnings_: undefined,
      },
    };
    return { viewer, emitted };
  }

  /** A host's wiring, as Examples.tsx and exampleDriver.ts do it. */
  function hosted() {
    const { viewer, emitted } = fakeViewer();
    const ion = createExampleIon({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
      onFailed: (role, error) => contentFailed(viewer as never, role, error),
    });
    return { ion, emitted, viewer };
  }

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it.each([
    ["401", 401, "refused"],
    ["404", 404, "notInAccount"],
    ["a network failure", "network", "unreachable"],
  ] as const)(
    "warns with the role and the reason after %s on every asset, once per role, never naming a token",
    async (_name, failure, reason) => {
      answer = () => failure;
      const { ion, emitted } = hosted();
      await ion.terrain(1).catch(() => undefined);
      await ion.terrain(1).catch(() => undefined);
      await ion.imagery(2).catch(() => undefined);
      expect(emitted.map(({ role, reason: r }) => [role, r])).toEqual([
        ["terrain", reason],
        ["imagery", reason],
      ]);
      for (const warning of emitted) {
        expect(warning.message).not.toMatch(/canary|assets\.test|\b[12]\b/);
        // The warning whole, every field of it.
        const whole = (await reachable(warning)).join("\n");
        expect(whole).not.toMatch(/canary|assets\.test/);
      }
    },
  );

  it("doesn't warn when the evaluation token serves the asset", async () => {
    const { ion, emitted } = hosted();
    await ion.terrain(1);
    await ion.imagery(2);
    expect(emitted).toEqual([]);
  });

  it("warns nothing for a destroyed viewer", async () => {
    answer = () => 401;
    const { ion, emitted, viewer } = hosted();
    viewer.state.destroyed = true;
    await ion.terrain(1).catch(() => undefined);
    expect(emitted).toEqual([]);
  });
});
