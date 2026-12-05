// The split of a package's README from the repository's setup (CS-932). A README
// that a package packs is read by people who install it, so it never names a
// setup step, Dyno, the dev servers or Open CASCADE. Those are in tools/dyno/README.md
// (setup and data) and docs/ (module notes). This reads the package manifests
// and their READMEs from disk and nothing else: no network, no process.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));

/** What a packed README may not name, with what to call it in a failure. */
const FORBIDDEN: readonly { readonly what: string; readonly re: RegExp }[] = [
  { what: "a setup step (npm run setup)", re: /npm run setup/ },
  { what: "the setup store (.cesium-bench)", re: /\.cesium-bench/ },
  { what: "a setup variable (FRAMES_DATA_DIR)", re: /FRAMES_DATA_DIR/ },
  { what: "Dyno", re: /\bdyno\b/i },
  {
    what: "the dev servers",
    re: /\bdev(?:elopment)? servers?\b|npm run dev\b/i,
  },
  { what: "Open CASCADE", re: /open[ -]?cascade/i },
];

/** The folders that hold packages: each subfolder with a package.json is one. */
const PACKAGE_FOLDERS = ["packages", "tools"];

interface Manifest {
  readonly files?: readonly string[];
}

/**
 * The READMEs that a package's `files` list packs, from the repository at
 * `base`: a package with a `files` list always packs its root README (npm adds
 * it), and a `files` entry named README is that README.
 */
function packedReadmes(base: string): string[] {
  const found: string[] = [];
  for (const folder of PACKAGE_FOLDERS) {
    let names: string[];
    try {
      names = readdirSync(join(base, folder));
    } catch {
      continue;
    }
    for (const name of names.sort()) {
      const dir = `${folder}/${name}`;
      let manifest: Manifest;
      try {
        manifest = JSON.parse(
          readFileSync(join(base, dir, "package.json"), "utf8"),
        ) as Manifest;
      } catch {
        continue;
      }
      if (!Array.isArray(manifest.files)) {
        continue;
      }
      const readmes = new Set<string>();
      for (const file of readdirSync(join(base, dir))) {
        if (/^README(\.[a-z]+)?$/i.test(file)) {
          readmes.add(`${dir}/${file}`);
        }
      }
      for (const entry of manifest.files) {
        if (/(^|\/)README(\.[a-z]+)?$/i.test(entry)) {
          readmes.add(`${dir}/${entry.replace(/^\.\//, "")}`);
        }
      }
      found.push(...[...readmes].sort());
    }
  }
  return found;
}

/** One line per forbidden mention: `<README>:<line>: <what>: <the line>`. */
function readmeProblems(base: string): string[] {
  return packedReadmes(base).flatMap((readme) => {
    let text: string;
    try {
      text = readFileSync(join(base, readme), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .flatMap((line, i) =>
        FORBIDDEN.filter(({ re }) => re.test(line)).map(
          ({ what }) =>
            `${readme}:${i + 1}: names ${what}: ${line.trim().slice(0, 100)}`,
        ),
      );
  });
}

describe("the READMEs that packages pack", () => {
  it("name no setup step, Dyno, dev server or Open CASCADE, and the scan finds the umbrella's", () => {
    const readmes = packedReadmes(root);
    expect(readmes).toContain("packages/cesium/README.md");
    expect(readmes.length).toBeGreaterThanOrEqual(8);
    expect(readmeProblems(root)).toEqual([]);
  });

  describe("the check itself, on a repository in a temporary folder", () => {
    const base = mkdtempSync(join(tmpdir(), "cesium-readmes-"));
    afterAll(() => rmSync(base, { recursive: true, force: true }));

    function pack(dir: string, manifest: object, readme?: string): void {
      mkdirSync(join(base, dir), { recursive: true });
      writeFileSync(join(base, dir, "package.json"), JSON.stringify(manifest));
      if (readme !== undefined) {
        writeFileSync(join(base, dir, "README.md"), readme);
      }
    }

    pack("packages/clean", { files: ["dist"] }, "# clean\n\nInstall it.\n");
    pack(
      "packages/dirty",
      { files: ["dist", "README.md"] },
      [
        "# dirty",
        "",
        "Run `npm run setup` first.",
        "The data is in ~/.cesium-bench/frames, set by FRAMES_DATA_DIR.",
        "Open Dyno, then the dev server.",
        "It loads OpenCascade.js, an Open CASCADE build.",
      ].join("\n"),
    );
    // A private tool with no `files` list packs nothing, so its README is its own.
    pack("tools/dyno", { name: "@cesium/dyno" }, "# Dyno\n\nnpm run setup\n");

    it("finds the READMEs of packages with a files list, and only those", () => {
      expect(packedReadmes(base)).toEqual([
        "packages/clean/README.md",
        "packages/dirty/README.md",
      ]);
    });

    it("names the README and the line of each mention", () => {
      const problems = readmeProblems(base);
      expect(
        problems.every((p) => p.startsWith("packages/dirty/README.md:")),
      ).toBe(true);
      expect(problems.map((p) => p.split(":").slice(0, 2).join(":"))).toEqual([
        "packages/dirty/README.md:3",
        "packages/dirty/README.md:4",
        "packages/dirty/README.md:4",
        "packages/dirty/README.md:5",
        "packages/dirty/README.md:5",
        "packages/dirty/README.md:6",
      ]);
      expect(problems[0]).toContain("a setup step (npm run setup)");
    });
  });
});
