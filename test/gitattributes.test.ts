// Every checkout gets LF line endings (CS-1739): the repository's own
// .gitattributes, read by git in a temporary repository, says `lf` for text
// and no conversion for binary formats. It never reads the live index.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");

let repo = "";

function git(...args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
}

/** The value of one attribute for each path: "lf", "unset", "auto"... */
function attr(name: string, paths: string[]): Map<string, string> {
  const out = git("check-attr", name, "--", ...paths);
  const values = new Map<string, string>();
  for (const line of out.trim().split("\n")) {
    const m = /^(.*): [^:]+: (.*)$/.exec(line);
    expect(m, line).not.toBeNull();
    values.set(m![1]!, m![2]!);
  }
  return values;
}

const TEXT = [
  "README.md",
  "packages/core/src/index.ts",
  "packages/core/src/shader.slang",
  "packages/core/src/shader.wgsl",
  "scripts/build.mjs",
  "package.json",
  "pnpm-lock.yaml",
  "handbook/index.html",
  "tileset.json",
];

const BINARY = [
  "image.png",
  "photo.jpg",
  "tile.b3dm",
  "model.glb",
  "points.pnts",
  "instances.i3dm",
  "composite.cmpt",
  "texture.ktx2",
  "font.ttf",
  "font.woff2",
  "module.wasm",
  "data.bin",
];

describe(".gitattributes", () => {
  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "cesium-gitattributes-"));
    git("init", "--quiet");
    copyFileSync(join(root, ".gitattributes"), join(repo, ".gitattributes"));
  });

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("pins LF for text files", () => {
    const eol = attr("eol", TEXT);
    for (const path of TEXT) {
      expect(eol.get(path), path).toBe("lf");
    }
  });

  it("leaves text detection to git, so text files are converted", () => {
    const text = attr("text", TEXT);
    for (const path of TEXT) {
      expect(["auto", "set"], path).toContain(text.get(path));
    }
  });

  it("marks binary formats binary: no text conversion", () => {
    const text = attr("text", BINARY);
    const diff = attr("diff", BINARY);
    for (const path of BINARY) {
      expect(text.get(path), `${path} text`).toBe("unset");
      expect(diff.get(path), `${path} diff`).toBe("unset");
    }
  });
});
