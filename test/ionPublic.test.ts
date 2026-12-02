// Which token asks ion first for Dyno's public samples (CS-1713): the
// evaluation token, so a public sample loads in one endpoint round trip, and
// the account's only where ion turns that away. Anything outside the list
// keeps asking with the account's token first. The tokens are canaries,
// never real ones, and no error here may hold either.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ION_ASSETS,
  askIon,
  isPublicSample,
} from "../bench/suite/ionPublic.ts";

const ACCOUNT = "canary-account-token-for-the-owner-account";
const EVALUATION = "canary-evaluation-token-for-public-assets";

/** An asset outside the list. */
const OUTSIDE = 999001;
const NYC = 75343;

/** What each ask used, in order. */
const asked: Array<[number, "account" | "evaluation"]> = [];
/** Whether a token reaches an asset. */
let reaches: (asset: number, token: string) => boolean;
let refusal = 404;

function ask(asset: number, accountToken: string | undefined) {
  const go = (use: "account" | "evaluation") => async () => {
    asked.push([asset, use]);
    const token = use === "account" ? accountToken : EVALUATION;
    if (token === undefined || !reaches(asset, token)) {
      throw new Error(
        `ion asset ${asset}: endpoint request failed (${refusal})`,
      );
    }
    return use;
  };
  return {
    asset,
    accountToken,
    evaluationToken: EVALUATION as string | undefined,
    withAccount: go("account"),
    withEvaluation: go("evaluation"),
  };
}

beforeEach(() => {
  asked.length = 0;
  refusal = 404;
  // By default the account reaches only what's its own, and the evaluation
  // token reaches every public sample.
  reaches = (asset, token) =>
    token === EVALUATION ? isPublicSample(asset) : asset === OUTSIDE;
});

describe("isPublicSample", () => {
  it("is Dyno's own list, by number or text", () => {
    for (const [id] of ION_ASSETS) {
      expect(isPublicSample(id)).toBe(true);
      expect(isPublicSample(Number(id))).toBe(true);
    }
    expect(isPublicSample(OUTSIDE)).toBe(false);
    expect(isPublicSample("1")).toBe(false);
  });
});

describe("askIon", () => {
  it("asks a public sample with the evaluation token alone: one ask, no account token", async () => {
    expect(await askIon(ask(NYC, ACCOUNT))).toBe("evaluation");
    expect(asked).toEqual([[NYC, "evaluation"]]);
  });

  it.each(ION_ASSETS.map(([id]) => Number(id)))(
    "asks public sample %i with the evaluation token first",
    async (asset) => {
      await askIon(ask(asset, ACCOUNT));
      expect(asked).toEqual([[asset, "evaluation"]]);
    },
  );

  it("asks with the account's token only when the evaluation token is turned away", async () => {
    // The evaluation token is refused (say, revoked), and this account has the asset.
    reaches = (_asset, token) => token === ACCOUNT;
    for (const status of [401, 404]) {
      asked.length = 0;
      refusal = status;
      expect(await askIon(ask(NYC, ACCOUNT))).toBe("account");
      expect(asked).toEqual([
        [NYC, "evaluation"],
        [NYC, "account"],
      ]);
    }
  });

  it("doesn't ask the account's token after an error that isn't a denial", async () => {
    refusal = 500;
    reaches = () => false;
    await expect(askIon(ask(NYC, ACCOUNT))).rejects.toThrow(/\(500\)/);
    expect(asked).toEqual([[NYC, "evaluation"]]);
  });

  it("with no account token of its own, a public sample is one ask and its error stays", async () => {
    reaches = () => false;
    await expect(askIon(ask(NYC, undefined))).rejects.toThrow(/\(404\)/);
    expect(asked).toEqual([[NYC, "evaluation"]]);
  });

  it("asks content outside the list with the account's token first", async () => {
    expect(await askIon(ask(OUTSIDE, ACCOUNT))).toBe("account");
    expect(asked).toEqual([[OUTSIDE, "account"]]);
  });

  it("retries a public asset outside the list with the evaluation token after a denial", async () => {
    reaches = (asset, token) => token === EVALUATION && asset === OUTSIDE;
    for (const status of [401, 404]) {
      asked.length = 0;
      refusal = status;
      expect(await askIon(ask(OUTSIDE, ACCOUNT))).toBe("evaluation");
      expect(asked).toEqual([
        [OUTSIDE, "account"],
        [OUTSIDE, "evaluation"],
      ]);
    }
  });

  it("is one ask when the account's token is the evaluation token", async () => {
    const same = { ...ask(NYC, EVALUATION), accountToken: EVALUATION };
    await askIon(same);
    expect(asked).toEqual([[NYC, "account"]]);
  });

  it("without an evaluation token, asks the account's and says why there is no retry", async () => {
    reaches = () => false;
    const none = {
      ...ask(NYC, ACCOUNT),
      evaluationToken: undefined,
      evaluationMissing: "the evaluation token isn't available",
    };
    await expect(askIon(none)).rejects.toThrow(
      /\(404\).*the evaluation token isn't available/,
    );
    expect(asked).toEqual([[NYC, "account"]]);
  });

  it("holds neither token in an error", async () => {
    reaches = () => false;
    const failure = await askIon(ask(NYC, ACCOUNT)).catch(
      (error: unknown) => error,
    );
    const text = (failure as Error).message;
    expect(text).not.toContain(ACCOUNT);
    expect(text).not.toContain(EVALUATION);
  });
});

describe("the call sites", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

  it("the viewer page asks through askIon, with the account's token and the evaluation one in separate asks", () => {
    const host = read("bench/suite/views/viewerHost.ts");
    expect(host).toContain("askIon(");
    expect(host).toMatch(/withEvaluation:[\s\S]*resolver: EVALUATION/);
    // Which token goes in which argument: the account's, then the evaluation one.
    expect(host).toMatch(
      /accountToken: ionDefaults\.accessToken,\s*evaluationToken: DEFAULT_ION_TOKEN/,
    );
    // The page's list is ionPublic's: one list for both.
    expect(host).toMatch(/import \{ ION_ASSETS, askIon \} from "..\/ionPublic/);
    expect(host).not.toMatch(/export const ION_ASSETS/);
  });

  it("the gallery and the example driver both build their content with dynoIonProfile and both tokens", () => {
    for (const path of [
      "bench/suite/views/Examples.tsx",
      "bench/suite/exampleDriver.ts",
    ]) {
      const source = read(path);
      expect(source, path).toMatch(
        /dynoIonProfile\(\{[\s\S]*token[\s\S]*evaluationToken: DEFAULT_ION_TOKEN/,
      );
    }
  });
});
