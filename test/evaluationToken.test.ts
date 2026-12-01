import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EVALUATION_TOKEN,
  EVALUATION_TOKEN_ERROR,
} from "virtual:dyno-evaluation-token";
import {
  evaluationToken,
  evaluationTokenIn,
  readEvaluationToken,
} from "../bench/suite/evaluationToken.mjs";
import {
  DEFAULT_ION_TOKEN,
  EVALUATION_TOKEN_MISSING,
} from "../bench/suite/ionToken.ts";

// A made-up JWT-shaped string: never a real token.
const FAKE = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl";

/** A fixture engine folder whose Core/Ion.js has `body`. */
function engineWith(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), "evaluation-token-"));
  mkdirSync(join(dir, "Core"));
  writeFileSync(join(dir, "Core", "Ion.js"), body);
  return dir;
}

describe("CesiumJS's evaluation token (CS-1701)", () => {
  // The pinned 1.x is a dev dependency (bench/suite/pinned1x.mjs). If its
  // token can't be read, Dyno can't load public ion assets outside the
  // account: this fails instead of the viewer finding out. It asserts the
  // token's shape, never its value.
  it("is found in the pinned 1.x's Core/Ion.js and has a token's shape", () => {
    const found = readEvaluationToken();
    expect(found).not.toHaveProperty("error");
    expect("token" in found && found.token).toMatch(
      /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/,
    );
  });

  it("reaches Dyno's code through the virtual module, not the dependency optimizer", () => {
    expect(EVALUATION_TOKEN_ERROR).toBeUndefined();
    expect(EVALUATION_TOKEN).toMatch(/^eyJ/);
    expect(DEFAULT_ION_TOKEN).toBe(EVALUATION_TOKEN);
    expect(EVALUATION_TOKEN_MISSING).toBeUndefined();
  });

  it("is never imported as a `?raw` module again", () => {
    // Vite's optimizer pre-bundles such an import as JavaScript, so a regex
    // over its text finds nothing and the fallback goes silent.
    const root = fileURLToPath(new URL("../bench/suite/", import.meta.url));
    const text = readFileSync(join(root, "ionToken.ts"), "utf8");
    expect(text).not.toMatch(/Core\/Ion\.js\?raw/);
    expect(text).toContain("virtual:dyno-evaluation-token");
  });

  it("finds the token in a source and checks its shape", () => {
    expect(evaluationTokenIn(`Ion.defaultAccessToken = "${FAKE}";`)).toEqual({
      token: FAKE,
    });
  });

  it("says why there is none, and never what the file held", () => {
    const none = evaluationTokenIn("export default {};");
    expect(none).toHaveProperty("error");
    const bad = evaluationTokenIn(`Ion.defaultAccessToken = "not-a-jwt-xyz";`);
    expect(bad).toHaveProperty("error");
    expect(JSON.stringify(bad)).not.toContain("not-a-jwt-xyz");
    const missing = readEvaluationToken(join(tmpdir(), "no-such-engine-dir"));
    expect(missing).toHaveProperty("error");
  });

  it("serves a missing token as an error in the module, and warns", () => {
    const warnings: string[] = [];
    const plugin = evaluationToken(engineWith("export default {};"));
    const resolved = (plugin.resolveId as (id: string) => string | undefined)(
      "virtual:dyno-evaluation-token",
    );
    expect(resolved).toBeDefined();
    const code = (
      plugin.load as (this: object, id: string) => string | undefined
    ).call({ warn: (text: string) => warnings.push(text) }, resolved!);
    expect(code).toContain("EVALUATION_TOKEN = undefined");
    expect(code).toMatch(/EVALUATION_TOKEN_ERROR = "Core\/Ion\.js has no/);
    expect(warnings).toHaveLength(1);
  });

  it("serves a found token and doesn't warn", () => {
    const warnings: string[] = [];
    const plugin = evaluationToken(
      engineWith(`Ion.defaultAccessToken = "${FAKE}";`),
    );
    const resolved = (plugin.resolveId as (id: string) => string | undefined)(
      "virtual:dyno-evaluation-token",
    );
    const code = (
      plugin.load as (this: object, id: string) => string | undefined
    ).call({ warn: (text: string) => warnings.push(text) }, resolved!);
    expect(code).toContain(`EVALUATION_TOKEN = "${FAKE}"`);
    expect(code).toContain("EVALUATION_TOKEN_ERROR = undefined");
    expect(warnings).toEqual([]);
  });
});
