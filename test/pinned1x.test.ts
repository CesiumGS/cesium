// The pinned CesiumJS 1.x (CS-611): `cesium-1x`, an npm alias of a published
// `cesium` release at an exact version, a dev dependency of the workspace root
// (docs/design/repository-build-and-release.md, "Parity and Dyno without 1.x's
// source"). Its own @cesium/* dependencies must never stand in for 2.0's.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PINNED_1X } from "../bench/suite/engines.mjs";
import { pinned1x } from "../bench/suite/pinned1x.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
/** This file holds the forbidden forms as samples, so the scans skip it. */
const self = fileURLToPath(import.meta.url);
const next = join(root, "packages", "cesium");
/** 2.0's folders: its packages and the harness at the root (CS-835). */
const twoZero = [
  "packages",
  ...["test", "parity", "bench", "lab", "handbook", "examples", "demo"],
  ...["spikes", "standalone", "scripts", "tools"],
].map((dir) => join(root, dir));
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

/**
 * pnpm-lock.yaml (CS-1091), read by its two-space layout: no YAML parser is
 * a declared dependency. A section's entries are the keys indented by two
 * spaces, each with the lines below it.
 */
const lockText = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
function lockSection(name: string): Map<string, string> {
  const heading = `\n${name}:\n`;
  const start = lockText.indexOf(heading);
  if (start < 0) {
    throw new Error(`pnpm-lock.yaml has no ${name} section`);
  }
  const entries = new Map<string, string>();
  let key = "";
  for (const line of lockText.slice(start + heading.length).split("\n")) {
    if (/^\S/.test(line)) {
      break;
    }
    // An entry with nothing under it is written on one line: `tools/dyno: {}`.
    const head = /^ {2}(\S.*?):(?: \{\})?$/.exec(line);
    if (head) {
      key = head[1]!.replace(/^'(.*)'$/, "$1");
      entries.set(key, "");
    } else if (key && line.trim()) {
      entries.set(key, `${entries.get(key)}${line}\n`);
    }
  }
  return entries;
}
const importers = lockSection("importers");
const lockPackages = lockSection("packages");
const rootManifest = json(join(root, "package.json")) as {
  devDependencies: Record<string, string>;
};

/** The workspace's folders (the lockfile's importers), by package name. */
const workspaces = new Map(
  [...importers.keys()].map((path) => [
    (json(join(root, path, "package.json")) as { name: string }).name,
    path,
  ]),
);

/** 2.0's own source: what ships and what it tests and measures with. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "generated" || name === "work") {
      continue;
    }
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      sources(path, out);
    } else if (/\.(ts|tsx|mts|mjs|js)$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

/** A 1.x package folder under a 1.x tree: `engine/Source`, not 2.0's `core/src`. */
const TREE_PACKAGES = "(?:engine|core|widgets|gltf)";
const treePath = new RegExp(
  [
    // A string that climbs to a 1.x folder.
    `(?:\\.\\./)+(?:${TREE_PACKAGES}/Source\\b|Specs/Data\\b|Build/CesiumUnminified\\b)`,
    // A path in a template (after `${dir}/`) or at the start of a string; prose
    // that names a 1.x file, such as the handbook's, is not a path.
    `(?:\\}/|["'])packages/${TREE_PACKAGES}/Source\\b`,
    // join() and resolve() of folder names: "engine", "Source" and so on.
    `["'\\x60]${TREE_PACKAGES}["'\\x60]\\s*,\\s*["'\\x60]Source["'\\x60]`,
    `["'\\x60]Specs["'\\x60]\\s*,\\s*["'\\x60]Data["'\\x60]`,
    `["'\\x60]Build["'\\x60]\\s*,\\s*["'\\x60]CesiumUnminified["'\\x60]`,
  ].join("|"),
);
/** The one file that finds the pin's build, from the pin's own folder. */
const pinResolver = join(root, "bench", "suite", "pinned1x.mjs");

/** Whether a file builds a path into a 1.x tree (the pin's resolver excepted). */
function reachesIntoTree(text: string, file: string): boolean {
  return file !== pinResolver && treePath.test(text);
}

/**
 * 1.x's packages by name, in import() and require(). 2.0's @cesium/core is
 * its own, and so is `cesium`, the umbrella (CS-1697): 1.x is `cesium-1x` here.
 */
const dynamic1x =
  /\b(?:import|require)\s*\(\s*["'\x60](?:cesium-1x|@cesium\/(?:engine|widgets|gltf))(?:\/[^"'\x60]*)?["'\x60]/;

/** Whether a file loads a 1.x package by import() or require(). */
function dynamicallyLoads1x(text: string): boolean {
  return dynamic1x.test(text);
}

describe("the pinned 1.x", () => {
  it("is an exact npm alias of a cesium release, the one Dyno names", () => {
    expect(rootManifest.devDependencies["cesium-1x"]).toBe(
      `npm:cesium@${PINNED_1X}`,
    );
    expect(importers.get(".")).toContain(
      `      cesium-1x:\n        specifier: npm:cesium@${PINNED_1X}\n        version: cesium@${PINNED_1X}\n`,
    );
    // A registry package's resolution has an integrity and no tarball or
    // directory: pnpm writes those only for packages from elsewhere.
    expect(lockPackages.get(`cesium@${PINNED_1X}`)).toMatch(
      /^ {4}resolution: \{integrity: sha512-[^,}]+\}\n/,
    );
  });

  it("installs 1.x's engine and widgets from the registry, not from this repository", () => {
    for (const [name, major] of [
      ["@cesium/engine", "26."],
      ["@cesium/widgets", "16."],
    ] as const) {
      const versions = [...lockPackages.keys()]
        .filter((key) => key.startsWith(`${name}@`))
        .map((key) => key.slice(name.length + 1));
      expect(versions.length, name).toBeGreaterThan(0);
      for (const version of versions) {
        expect(version.startsWith(major), `${name}@${version}`).toBe(true);
        expect(lockPackages.get(`${name}@${version}`)).toMatch(
          /^ {4}resolution: \{integrity: sha512-[^,}]+\}\n/,
        );
      }
      expect(lockText).not.toMatch(
        new RegExp(`'${name}':\\n {8}specifier: [^\\n]+\\n {8}version: link:`),
      );
      expect(workspaces.has(name), name).toBe(false);
    }
  });

  it("resolves its oracles from its own dependencies", () => {
    const pin = pinned1x();
    expect(pin.version).toBe(PINNED_1X);
    expect(pin.core.version).toMatch(/^0\.1\./);
    expect(pin.engine.version).toMatch(/^26\./);
    expect(pin.widgets.version).toMatch(/^16\./);
    for (const dir of [pin.core.dir, pin.engine.dir, pin.widgets.dir]) {
      expect(dir.includes(`${join("node_modules", "@cesium")}`), dir).toBe(
        true,
      );
      expect(existsSync(dir), dir).toBe(true);
    }
    expect(existsSync(join(pin.build, "Cesium.js"))).toBe(true);
  });

  it("is the only way into 1.x: nothing of 2.0's reaches into a 1.x tree", () => {
    const offenders = twoZero
      .flatMap((dir) => sources(dir))
      .filter((file) => file !== self)
      .filter((file) => reachesIntoTree(readFileSync(file, "utf8"), file));
    expect(offenders).toEqual([]);
  });

  it("never imports 1.x's packages dynamically, by import() or require()", () => {
    const offenders = twoZero
      .flatMap((dir) => sources(dir))
      .filter((file) => file !== self)
      .filter((file) => dynamicallyLoads1x(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("recognizes each way of reaching 1.x that it forbids", () => {
    // A ../ string, a join() or resolve() of folder names, a template path.
    for (const text of [
      'const a = "../../engine/Source/Core/Cartesian3.js";',
      'const a = join(root, "packages", "engine", "Source");',
      'const a = path.resolve(here, "..", "widgets", "Source", "x.js");',
      'const a = join(root, "Specs", "Data", "Models");',
      "const a = `${root}/packages/core/Source/Core`;",
      'const a = "packages/gltf/Source/index.js";',
      'const a = join(root, "Build", "CesiumUnminified");',
    ]) {
      expect(reachesIntoTree(text, "x.ts"), text).toBe(true);
    }
    for (const text of [
      'import("cesium-1x");',
      'await import("@cesium/engine/Source/Core/Cartesian3.js");',
      'const c = require("cesium-1x");',
      "const w = await import(`@cesium/widgets`);",
    ]) {
      expect(dynamicallyLoads1x(text), text).toBe(true);
    }
    // 2.0's own packages, the pin's resolver and prose about 1.x are fine.
    expect(
      reachesIntoTree("<C>packages/engine/Source/Scene/ShadowMap.js</C>", "x"),
    ).toBe(false);
    expect(reachesIntoTree('join(root, "packages", "core", "src")', "x")).toBe(
      false,
    );
    expect(dynamicallyLoads1x('await import("@cesium/core");')).toBe(false);
    expect(dynamicallyLoads1x('await import("cesium/ion");')).toBe(false);
    expect(dynamicallyLoads1x('await import("./cesium.js");')).toBe(false);
  });

  it("never stands in for the workspace's @cesium/core", () => {
    const core = workspaces.get("@cesium/core");
    if (core) {
      // Once 2.0 has a package named @cesium/core, the name resolves to it
      // in every workspace package that names it, and 1.x's 0.1.x stays
      // with the 1.x packages that need it.
      let named = 0;
      for (const [path, body] of importers) {
        const entry =
          /'@cesium\/core':\n {8}specifier: [^\n]+\n {8}version: ([^\n]+)\n/.exec(
            body,
          );
        if (!entry) {
          continue;
        }
        named++;
        expect(entry[1], path).toBe(
          `link:${relative(join(root, path), join(root, core)).split(sep).join("/")}`,
        );
      }
      expect(named).toBeGreaterThan(0);
      const resolved = createRequire(join(next, "package.json")).resolve(
        "@cesium/core/package.json",
      );
      expect(json(resolved).version).not.toMatch(/^0\.1\./);
    } else {
      // Until then 1.x's @cesium/core may hoist, so nothing of 2.0's may
      // import it, or any other 1.x package, by name.
      const named =
        /\bfrom\s+["'](?:cesium-1x|@cesium\/(?:core|engine|widgets|gltf))(?:\/[^"']*)?["']/;
      const offenders = twoZero
        .flatMap((dir) => sources(dir))
        .filter((file) => named.test(readFileSync(file, "utf8")));
      expect(offenders).toEqual([]);
    }
  });
});
