import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  EXPORT_NAME,
  exportsDirectory,
  listExports,
  uncheckedDirectory,
} from "../bench/suite/docsExport.mjs";
import {
  DYNO_BASE,
  EXPORT_BASE,
  docsPathOf,
  setDocsBase,
} from "../handbook/src/nav.ts";
import { getLiveViewer, setLiveViewer } from "../handbook/src/hostSlots.ts";
import { parseRoute, routeHash } from "../handbook/src/reference.ts";

// The Docs page (CS-1145): the handbook's tabs at `#/docs/<tab>` in Dyno and at
// `#/<tab>` in the export, from one set of tabs.

afterEach(() => setDocsBase(EXPORT_BASE));

describe("the handbook's address, in either home", () => {
  it("reads the path after the base, and nothing else", () => {
    expect(docsPathOf("#/reference/Engine", EXPORT_BASE)).toBe(
      "reference/Engine",
    );
    expect(docsPathOf("#/docs/reference/Engine", DYNO_BASE)).toBe(
      "reference/Engine",
    );
    expect(docsPathOf("#/docs", DYNO_BASE)).toBe("");
    expect(docsPathOf("#/runs", DYNO_BASE)).toBeUndefined();
  });

  it("gives the API reference's routes the base of the page they are in", () => {
    const route = { view: "symbol", id: "core:Engine" } as const;
    expect(routeHash(route)).toBe("#/reference/core:Engine");
    expect(parseRoute("#/reference/core:Engine")).toEqual(route);
    setDocsBase(DYNO_BASE);
    expect(routeHash(route)).toBe("#/docs/reference/core:Engine");
    expect(parseRoute("#/docs/reference/core:Engine")).toEqual(route);
    expect(parseRoute("#/docs/reference/group/frames")).toEqual({
      view: "group",
      id: "frames",
    });
    // Another page of Dyno's is not the reference.
    expect(parseRoute("#/reference/core:Engine")).toEqual({ view: "all" });
  });

  it("has no tab that writes a bare #/ link, which would leave Dyno's Docs page", () => {
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? sources(join(dir, e.name))
          : /\.(ts|tsx)$/.test(e.name)
            ? [join(dir, e.name)]
            : [],
      );
    const here = new URL("../handbook/src", import.meta.url).pathname;
    const bare = /(?:href|to)=(?:"#\/|\{`#\/)|href: "#\//;
    const offenders = sources(here)
      .filter((f) => !f.endsWith("/nav.ts"))
      .flatMap((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .flatMap((line, i) =>
            bare.test(line) ? [`${f.slice(here.length + 1)}:${i + 1}`] : [],
          ),
      );
    expect(offenders).toEqual([]);
  });
});

describe("the live viewer, and no recorded tour (CS-1145)", () => {
  it("is the host's to hand in: none until a page sets one", () => {
    expect(getLiveViewer()).toBeUndefined();
    const viewer = () => null;
    setLiveViewer(viewer);
    expect(getLiveViewer()).toBe(viewer);
  });

  it("leaves no tour's data or engine in the handbook's build or sources", () => {
    const here = new URL("../handbook", import.meta.url).pathname;
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.name === "generated" || e.name === "dist" || e.name === "node_modules"
          ? []
          : e.isDirectory()
            ? walk(join(dir, e.name))
            : [join(dir, e.name)],
      );
    const left = walk(here)
      .filter((f) => /\.(ts|tsx|mjs|css|json|md)$/.test(f))
      .filter((f) =>
        /reel-data|reel-index|live-engine|handbook-reel/.test(
          readFileSync(f, "utf8"),
        ),
      );
    expect(left.map((f) => f.slice(here.length + 1))).toEqual([]);
  });
});

describe("the export's files", () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });
  const makeRoot = () => {
    const root = mkdtempSync(join(tmpdir(), "docs-export-"));
    roots.push(root);
    return root;
  };

  it("names a page by its date and commit, and nothing else is offered", () => {
    expect(
      EXPORT_NAME.test("cesium-2.0-handbook-2026-12-01-152d9fea32.html"),
    ).toBe(true);
    expect(
      EXPORT_NAME.test("cesium-2.0-handbook-2026-12-01-152d9fea32-dirty.html"),
    ).toBe(true);
    for (const bad of [
      "index.html",
      "../x.html",
      "cesium-2.0-handbook-x.html",
      "a/cesium-2.0-handbook-2026-12-01-1.html",
    ]) {
      expect(EXPORT_NAME.test(bad), bad).toBe(false);
    }
  });

  it("lists the exports in the folder, newest first, and ignores other files", () => {
    const root = makeRoot();
    const dist = exportsDirectory(root);
    mkdirSync(dist, { recursive: true });
    expect(listExports(makeRoot())).toEqual([]);
    writeFileSync(
      join(dist, "cesium-2.0-handbook-2026-12-01-aaaaaaaaaa.html"),
      "a",
    );
    writeFileSync(join(dist, "notes.txt"), "b");
    expect(listExports(root).map((e) => e.name)).toEqual([
      "cesium-2.0-handbook-2026-12-01-aaaaaaaaaa.html",
    ]);
  });

  it("never lists a page built without the check: it sits in dist/unchecked", () => {
    const root = makeRoot();
    const held = uncheckedDirectory(root);
    mkdirSync(held, { recursive: true });
    writeFileSync(
      join(held, "cesium-2.0-handbook-2026-12-01-bbbbbbbbbb.html"),
      "x",
    );
    expect(held).toBe(join(exportsDirectory(root), "unchecked"));
    expect(listExports(root)).toEqual([]);
  });
});
