// Builds and published packages carry no Open CASCADE (CS-617; the owner on
// CS-310, 2026-11-30): the plugin, its presence in each build config, the
// package checks, and a guard on what the repository tracks. Every fixture is
// synthetic: planted bytes, never the real build, which stays in the setup
// store.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  OCCT_RULE,
  isOcctWasm,
  occtDependencyProblems,
  occtFilesProblems,
  occtGuard,
  occtInstalledChains,
  readPackedFiles,
} from "../scripts/build/vitePluginOcct.ts";
import { packages, repo } from "./packageGraph.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A WebAssembly module's header, then `strings`, as the build's names section holds them. */
const wasm = (...strings: string[]) =>
  new Uint8Array([
    0,
    0x61,
    0x73,
    0x6d,
    1,
    0,
    0,
    0,
    ...new TextEncoder().encode(strings.join("\0")),
  ]);

/** What an Open CASCADE build's glue looks like to the guard: an Emscripten factory naming its file. */
const GLUE =
  'async function Module(moduleArg={}){var Module=moduleArg;Module.preRun&&1;var f="replicad_single.wasm";return Module}export default Module;';

type Bundle = Record<
  string,
  | { type: "asset"; fileName: string; source: string | Uint8Array }
  | { type: "chunk"; fileName: string; code: string }
>;

const asset = (name: string, source: string | Uint8Array): Bundle => ({
  [name]: { type: "asset", fileName: name, source },
});
const chunk = (name: string, code: string): Bundle => ({
  [name]: { type: "chunk", fileName: name, code },
});

/** Runs the plugin's `generateBundle`; returns its error's message, if any. */
function run(files: Bundle): string | undefined {
  const hook = occtGuard().generateBundle as (
    this: { error(message: string): never },
    options: object,
    bundle: Bundle,
  ) => void;
  try {
    hook.call(
      {
        error: (message: string) => {
          throw new Error(message);
        },
      },
      {},
      files,
    );
  } catch (error) {
    return (error as Error).message;
  }
  return undefined;
}

describe("occtGuard", () => {
  it("refuses a WebAssembly module with Open CASCADE inside, under any name", () => {
    const message = run(
      asset("assets/kernel-3f9a.wasm", wasm("/src/opencascade/occt", "x")),
    );
    expect(message).toContain("assets/kernel-3f9a.wasm");
    expect(message).toContain("Open CASCADE's WebAssembly");
    expect(message).toContain("CS-617");
    expect(message).toContain(OCCT_RULE);
    expect(
      run(
        asset(
          "assets/a.bin",
          wasm("TopoDS_Shape", "BRepPrimAPI_MakeBox", "Standard_Failure"),
        ),
      ),
    ).toContain("assets/a.bin");
  });

  it("refuses its glue, a file named for a build, and a copy under another name", () => {
    expect(run(asset("assets/glue-1.js", GLUE))).toContain(
      "Open CASCADE's JavaScript glue",
    );
    expect(run(chunk("assets/main.js", `const a=1;${GLUE}`))).toContain(
      "assets/main.js",
    );
    for (const name of [
      "assets/replicad_single.wasm",
      "assets/replicad_with_exceptions-ab12.js",
      "assets/opencascade.wasm",
      "vendor/opencascade/x.dat",
    ]) {
      expect(run(asset(name, new Uint8Array([1, 2, 3]))), name).toContain(
        "a file named for an Open CASCADE build",
      );
    }
  });

  it("refuses a module or its glue inlined as base64, in a chunk or an asset", () => {
    const module = wasm("opencascade", "x".repeat(400));
    const encoded = Buffer.from(module).toString("base64");
    expect(
      run(
        chunk(
          "assets/main.js",
          `const u="data:application/wasm;base64,${encoded}";`,
        ),
      ),
    ).toContain("Open CASCADE's WebAssembly as base64");
    const glue = Buffer.from(`${GLUE}${"/".repeat(300)}`).toString("base64");
    expect(
      run(
        asset(
          "index.html",
          `<script src="data:text/javascript;base64,${glue}">`,
        ),
      ),
    ).toContain("Open CASCADE's JavaScript glue as base64");
  });

  it("refuses an import of one of its packages and a URL that fetches it", () => {
    for (const code of [
      'import oc from "opencascade.js";',
      "import oc from 'replicad-opencascadejs/src/replicad_single.js';",
      'const m = await import("@opencascade/core");',
    ]) {
      expect(run(chunk("a.js", code)), code).toContain(
        "an import of one of Open CASCADE's packages",
      );
    }
    for (const code of [
      'fetch("https://unpkg.com/replicad-opencascadejs@1.2.1/src/replicad_single.wasm")',
      'import("https://cdn.jsdelivr.net/npm/opencascade.js@1.1.1/dist/opencascade.full.js")',
      'new URL("//example.org/files/replicad_single.js", base)',
      "const u = `https://registry.npmjs.org/replicad-opencascadejs/-/replicad-opencascadejs-1.2.1.tgz`;",
    ]) {
      expect(run(chunk("a.js", code)), code).toContain(
        "a URL that fetches Open CASCADE",
      );
    }
  });

  it("refuses imports, not strings that cite a package's name", () => {
    for (const code of [
      'import"opencascade.js";',
      'export*from"replicad";',
      'const r = require("occt-import-js");',
      "import('replicad-opencascadejs')",
    ]) {
      expect(run(chunk("a.js", code)), code).toContain(
        "an import of one of Open CASCADE's packages",
      );
    }
    // Handbook-style text: sources and prose cite the name.
    for (const code of [
      'export const s = { short: "replicad-opencascadejs", url: "https://www.npmjs.com/package/replicad-opencascadejs" };',
      '<code>{"replicad-opencascadejs"}</code> is the build; see "replicad".',
      'const names = ["opencascade.js", "replicad"];',
    ]) {
      expect(run(chunk("a.js", code)), code).toBeUndefined();
    }
  });

  it("tells a run-time load by name from a bundled copy", () => {
    // `OcctKernel.load`'s default: a path on the host's own origin, imported
    // at run time. It holds no code and no bytes, so it passes.
    expect(
      run(
        chunk(
          "dist/brep/occt.js",
          'static async load(url = "/occt/replicad_single.js") { return (await import(/* @vite-ignore */ url)).default(); }',
        ),
      ),
    ).toBeUndefined();
    // The same name beside a bundled module or glue doesn't.
    expect(
      run({
        ...chunk("dist/brep/occt.js", 'load("/occt/replicad_single.js")'),
        ...asset(
          "assets/x.wasm",
          wasm("TopoDS_Shape", "TopExp_Explorer", "Standard_Transient"),
        ),
      }),
    ).toContain("assets/x.wasm");
    // The adapter's source, class names and all, is no copy.
    const adapter = readFileSync(
      join(root, "packages/core/src/brep/occt.ts"),
      "utf8",
    );
    expect(adapter).toContain("BRepPrimAPI_MakeBox");
    expect(run(chunk("dist/brep/occt.js", adapter))).toBeUndefined();
  });

  it("passes other WebAssembly, a citation and an unrelated bundle", () => {
    expect(
      run({
        ...asset(
          "assets/draco-1.wasm",
          wasm("draco", "decoder", "Standard_Failure"),
        ),
        ...asset("assets/runtime.wasm", wasm("cesium_runtime")),
        ...chunk(
          "docs.js",
          [
            "https://registry.npmjs.org/replicad-opencascadejs",
            "https://github.com/Open-Cascade-SAS/OCCT/issues/1652",
            "https://occt3d.com/open-cascade-technology/index.html",
          ].join(" "),
        ),
        ...asset("index.html", "<html></html>"),
        ...asset("a.png", new Uint8Array([137, 80, 78, 71])),
      }),
    ).toBeUndefined();
  });

  it("names every file it refuses", () => {
    expect(
      occtFilesProblems([
        { name: "a.wasm", bytes: wasm("opencascade") },
        { name: "b.js", text: GLUE },
        { name: "c.js", text: "1" },
      ]),
    ).toEqual([
      "a.wasm: Open CASCADE's WebAssembly",
      "b.js: Open CASCADE's JavaScript glue",
    ]);
  });

  it("recognizes the module by what's inside, two markers short of three", () => {
    expect(isOcctWasm(wasm("TopoDS_Shape", "gp_Pnt"))).toBe(false);
    expect(
      isOcctWasm(wasm("TopoDS_Shape", "TopExp_Explorer", "BOPAlgo_PaveFiller")),
    ).toBe(true);
    // Not WebAssembly: its words don't count.
    expect(
      isOcctWasm(new TextEncoder().encode("opencascade opencascade")),
    ).toBe(false);
  });
});

describe("the packages", () => {
  const manifests = packages.map((p) =>
    JSON.parse(readFileSync(join(repo, p.dir, "package.json"), "utf8")),
  );

  it("declare nothing of Open CASCADE, and install none through what they depend on", () => {
    expect(occtDependencyProblems(manifests)).toEqual([]);
    expect(
      packages.flatMap((p) => occtInstalledChains(join(repo, p.dir))),
    ).toEqual([]);
  });

  it("the detector flags each way a dependency could be declared", () => {
    for (const field of [
      "dependencies",
      "peerDependencies",
      "optionalDependencies",
      "devDependencies",
    ]) {
      for (const name of [
        "opencascade.js",
        "replicad-opencascadejs",
        "replicad",
        "occt-import-js",
        "@opencascade/core",
      ]) {
        expect(
          occtDependencyProblems([
            { name: "@cesium/x", [field]: { [name]: "1" } },
          ]),
          `${field} ${name}`,
        ).toHaveLength(1);
      }
    }
    expect(
      occtDependencyProblems([
        {
          name: "@cesium/x",
          dependencies: { kernel: "npm:opencascade.js@1.1.1" },
        },
        { name: "@cesium/y", bundleDependencies: ["replicad"] },
        { name: "@cesium/z", files: ["dist", "vendor/replicad_single.wasm"] },
        { name: "@cesium/w", dependencies: { draco3d: "1.5.7" } },
      ]),
    ).toHaveLength(3);
  });

  it("the installed walk finds Open CASCADE two packages down, and one that isn't installed it leaves", () => {
    const dir = mkdtempSync(join(tmpdir(), "occt-chain-"));
    try {
      const put = (at: string, name: string, deps: Record<string, string>) => {
        mkdirSync(at, { recursive: true });
        writeFileSync(
          join(at, "package.json"),
          JSON.stringify({ name, dependencies: deps }),
        );
      };
      put(join(dir, "pkg"), "pkg", { a: "1", missing: "1" });
      put(join(dir, "pkg", "node_modules", "a"), "a", { b: "1" });
      put(join(dir, "pkg", "node_modules", "b"), "b", {
        "replicad-opencascadejs": "1",
      });
      expect(occtInstalledChains(join(dir, "pkg"))).toEqual([
        "pkg → a → b → replicad-opencascadejs",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the installed walk reads an npm alias in any dependency field", () => {
    const dir = mkdtempSync(join(tmpdir(), "occt-alias-"));
    try {
      for (const field of ["dependencies", "peerDependencies"]) {
        const at = join(dir, field);
        mkdirSync(at, { recursive: true });
        writeFileSync(
          join(at, "package.json"),
          JSON.stringify({
            name: field,
            [field]: { kernel: "npm:opencascade.js@1.1.1" },
          }),
        );
        expect(occtInstalledChains(at), field).toEqual([`${field} → kernel`]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a packed folder is read for wasm, glue and names, and its prose is left alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "occt-packed-"));
    try {
      mkdirSync(join(dir, "dist", "assets"), { recursive: true });
      writeFileSync(
        join(dir, "README.md"),
        "Uses `replicad-opencascadejs` from setup.",
      );
      writeFileSync(join(dir, "dist", "index.js"), "export {};");
      expect(occtFilesProblems(readPackedFiles(dir))).toEqual([]);
      writeFileSync(
        join(dir, "dist", "assets", "k-1.wasm"),
        wasm("opencascade"),
      );
      writeFileSync(join(dir, "dist", "assets", "g-1.mjs"), GLUE);
      // Renamed: read by content, not by extension.
      writeFileSync(join(dir, "dist", "assets", "g-2.png"), GLUE);
      writeFileSync(join(dir, "dist", "assets", "g-3.map"), GLUE);
      writeFileSync(
        join(dir, "dist", "assets", "k-2.txt"),
        wasm("opencascade"),
      );
      expect(occtFilesProblems(readPackedFiles(dir))).toEqual([
        "dist/assets/g-1.mjs: Open CASCADE's JavaScript glue",
        "dist/assets/g-2.png: Open CASCADE's JavaScript glue",
        "dist/assets/g-3.map: Open CASCADE's JavaScript glue",
        "dist/assets/k-1.wasm: Open CASCADE's WebAssembly",
        "dist/assets/k-2.txt: Open CASCADE's WebAssembly",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the build configs", () => {
  const occt = (text: string) => text.match(/\bocctGuard\(\)/g)?.length ?? 0;

  it("each lists it wherever it lists the sky-pack guard", () => {
    for (const file of [
      "vite.config.ts",
      "handbook/vite.config.ts",
      "scripts/build/library.mjs",
      "scripts/build/browser.mjs",
      "scripts/build/classic.mjs",
      "scripts/checkBundle.mjs",
      "scripts/checkNoBuildPages.mjs",
    ]) {
      const text = readFileSync(join(root, file), "utf8");
      expect(occt(text), file).toBe(text.match(/\bskyPackGuard\(\)/g)?.length);
      expect(occt(text), file).toBeGreaterThan(0);
    }
  });

  it("the detector flags a config without it", () => {
    expect(occt("plugins: [basisTranscoderEsm(), skyPackGuard()]")).toBe(0);
  });

  it("the build runs the dependency check, and the pack step the tarball check", () => {
    expect(readFileSync(join(root, "scripts/build.mjs"), "utf8")).toContain(
      "occtInstalledChains",
    );
    expect(
      readFileSync(join(root, "scripts/build/pack.mjs"), "utf8"),
    ).toContain("occtFilesProblems(readPackedFiles(dir))");
  });

  it("only the dev server serves the store's build at /occt/", () => {
    const text = readFileSync(join(root, "vite.config.ts"), "utf8");
    expect(text).toContain('serveDirectory("/occt", occt)');
    // `serveDirectory` is a `configureServer` plugin: no build copies the store.
    expect(text).toMatch(
      /function serveDirectory[\s\S]*?configureServer\(server\)/,
    );
    for (const file of [
      "scripts/build/library.mjs",
      "scripts/build/browser.mjs",
      "scripts/build/classic.mjs",
    ]) {
      expect(readFileSync(join(root, file), "utf8"), file).not.toContain(
        "occtDirectory",
      );
    }
  });
});

describe("the repository", () => {
  const tracked = execFileSync("git", ["ls-files", "-z", "."], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 << 20,
  })
    .split("\0")
    .filter(Boolean);

  it("tracks no Open CASCADE build, and no WebAssembly with Open CASCADE inside", () => {
    expect(tracked.length).toBeGreaterThan(100);
    const named = tracked.filter((f) =>
      /replicad_(single|with_exceptions|threaded)|(^|\/)opencascade/i.test(f),
    );
    expect(named).toEqual([]);
    const inside = tracked
      .filter((f) => f.endsWith(".wasm"))
      .filter((f) => isOcctWasm(readFileSync(join(root, f))));
    expect(inside).toEqual([]);
  });

  it("what examples and packages ship imports and fetches none of it", () => {
    const shipped = tracked.filter((f) =>
      /^(examples|handbook\/src|packages\/[^/]+\/src)\/.*\.(ts|tsx|mjs|js)$/.test(
        f,
      ),
    );
    expect(shipped.length).toBeGreaterThan(100);
    const problems = occtFilesProblems(
      shipped.map((name) => ({
        name,
        text: readFileSync(join(root, name), "utf8"),
      })),
    );
    expect(problems).toEqual([]);
  });

  it("the setup script is where it comes from, and it is not a package", () => {
    const text = readFileSync(join(root, "scripts/occtTools.mjs"), "utf8");
    expect(text).toContain("never committed and never bundled");
    expect(
      packages
        .map((p) => p.name)
        .filter((n) => /opencascade|occt|replicad/i.test(n)),
    ).toEqual([]);
  });
});
