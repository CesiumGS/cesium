// The handbook reads its figures from sources that stay current
// (handbook/DESIGN.md). These fail when one of them changes shape, so the
// reader is updated rather than the page quietly going wrong.
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  findSecrets,
  findUnembeddedImages,
  pipelineDrift,
  readFrameGraph,
  readPipelineFigures,
  parseCheckBundle,
  readBenchResults,
  readLayers,
  readCatalog,
  readHistory,
  provideExportFont,
  readOneX,
  readSurface,
  writeHandbookReference,
} from "../scripts/handbookData.mjs";
import {
  frontMatter,
  readPinnedRuns,
  readProjects,
  readTabHeaders,
  stateWords,
  verdictWords,
} from "../scripts/handbookContent.mjs";
import ts from "typescript";
import { UrlTemplateImagery } from "../packages/core/src/globe/ImageryProvider.ts";
import { TilingScheme } from "../packages/core/src/globe/TilingScheme.ts";
import { API_ROWS } from "../handbook/src/apiMap.ts";
import { highlight } from "../handbook/src/highlight.ts";
import { once } from "./sourceFileCache.ts";

// A hang guard, not a budget (CS-1605). Its snippet compile and tab walk
// hit their 120 s and 30 s limits at a load average near 100 on 2026-11-29.
// The limit is a few times the slowest loaded run, for every test and hook
// in the file; nothing it asserts reads a clock.
const HANG_GUARD_MS = 600_000;
vi.setConfig({ testTimeout: HANG_GUARD_MS, hookTimeout: HANG_GUARD_MS });

// What several tests read, each read once for the file (CS-1615): the API
// surface, 1.x's source and the tab headers (a git call per tab). The tests
// only read what these return.
const readSurfaceOnce = once(() => readSurface());
const readOneXOnce = once(() => readOneX());
const readTabHeadersOnce = once(() => readTabHeaders());

it("reads the API map per entry point", () => {
  const surface = readSurfaceOnce();
  const entries = surface.entries.map((e) => e.entry);
  expect(entries).toEqual(
    expect.arrayContaining([".", "time", "frames", "crs", "measure", "ui"]),
  );
  expect(surface.total).toBe(surface.entries.reduce((n, e) => n + e.total, 0));
  expect(surface.entries[0]!.names[0]).toEqual(
    expect.objectContaining({
      name: expect.any(String),
      kind: expect.any(String),
    }),
  );
});

it("reads the packages' rule and imports", () => {
  const { layers, allowed, edges, dynamicImports } = readLayers();
  expect(layers.map((l) => l.id).sort()).toEqual([
    "core",
    "crs",
    "frames",
    "ion",
    "measure",
    "time",
    "ui",
    "utilities",
  ]);
  expect(allowed.core).toEqual(["core", "utilities"]);
  // The rule the layer diagram draws: nothing leaves the core but to utilities.
  expect(
    edges.filter((e) => e.from === "core" && e.to !== "utilities"),
  ).toEqual([]);
  expect(dynamicImports.length).toBeGreaterThan(0);
});

it("parses the bundle check's report", () => {
  const report = parseCheckBundle(
    [
      "main chunk assets/globeOnlyViewer-Cahs37T8.js: 878.3 KB (250.5 KB gzipped)",
      "  imported with it: assets/shared-AAAAAAAA.js: 10.0 KB",
      "  lazy chunk assets/ephemeris-pyjVgMdF.js: 6.0 KB",
      "checkBundle: no X, Y or s series and no DAF reader in the main chunk or its static imports",
    ].join("\n"),
  );
  expect(report).toEqual({
    main: { kb: 878.3, gzipKb: 250.5 },
    eager: [{ name: "shared", kb: 10 }],
    lazy: [{ name: "ephemeris", kb: 6 }],
    clean: true,
  });
  expect(() => parseCheckBundle("something else")).toThrow(/main chunk/);
});

it("summarizes bench results per adapter, with no run errors in them", () => {
  const bench = readBenchResults();
  expect(bench.adapters.length).toBeGreaterThan(0);
  for (const adapter of bench.adapters) {
    expect(adapter.adapter).toEqual(expect.any(String));
    expect(adapter.runs).toBeGreaterThan(0);
    // Run errors can quote local paths, so they never reach the page.
    expect(adapter).not.toHaveProperty("errors");
    const parity = adapter.selection as
      { comparisons: number; exact: number; worst: number } | undefined;
    if (parity) {
      expect(parity.exact).toBeLessThanOrEqual(parity.comparisons);
      expect(parity.worst).toBeLessThanOrEqual(1);
    }
  }
});

it("finds what must not be in a page that gets passed around", () => {
  const dir = mkdtempSync(join(tmpdir(), "handbook-secrets-"));
  try {
    const file = join(dir, ".env.local");
    writeFileSync(
      file,
      '# a comment\nVITE_SOME_KEY="not-a-real-value-123"\nSHORT=abc\n',
    );
    const options = { files: [file], home: "/home/someone" };
    expect(findSecrets("<p>a clean page, abc</p>", options)).toEqual([]);
    const found = findSecrets("x not-a-real-value-123 y", options);
    expect(found).toEqual(["the value of VITE_SOME_KEY from .env.local"]);
    // A reason never repeats the value.
    expect(found.join()).not.toContain("not-a-real-value-123");
    const jwtShape = ["eyJhbGciOiJIUzI1", "eyJzdWIiOiIxMjM0", "c2lnbmF0dXJl"];
    expect(findSecrets(jwtShape.join("."), options)).toEqual([
      "a string shaped like an access token (a JWT)",
    ]);
    expect(findSecrets("file:///home/someone/x", options)).toEqual([
      "this machine's home directory",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("reads the frame graph's passes and targets from the source", () => {
  const { passes, textures } = readFrameGraph();
  const names = passes.map((p) => p.name);
  // In order, as they run.
  expect(names.indexOf("cull")).toBeLessThan(names.indexOf("opaque"));
  expect(names.indexOf("opaque")).toBeLessThan(names.indexOf("present"));
  const opaque = passes.find((p) => p.name === "opaque")!;
  expect(opaque.writes).toContain("depth.msaa");
  expect(textures.find((t) => t.name === "color.msaa")).toMatchObject({
    format: "rgba16float",
    multisampled: true,
  });
  expect(readPipelineFigures()).toMatchObject({
    drawRecordBytes: expect.any(Number),
    shadowCascades: expect.any(Number),
  });
});

it("reports where the pipeline's notes no longer match the code", () => {
  const graph = { passes: [{ name: "cull" }, { name: "new-pass" }] };
  const drift = pipelineDrift(graph, {
    PASSES: { cull: {}, "gone-pass": {} },
    SEAMS: [
      {
        id: "S1",
        guards: [{ file: "test/seams.test.ts", title: "no such test" }],
        code: [{ name: "NoSuchName", file: "src/render/layout.ts" }],
        passes: ["gone-pass"],
      },
    ],
    DECISIONS: [{ id: "D1", passes: ["gone-pass"] }],
  });
  expect(drift).toHaveLength(6);
  expect(drift.join()).toContain('"new-pass" has no note');
  expect(drift.join()).toContain('no test "no such test"');
});

it("every seam note's code names and guard tests are where it says", async () => {
  const notes = await import("../handbook/src/pipeline.ts");
  // The graph has exactly the noted passes, so only code and tests can drift.
  const graph = { passes: Object.keys(notes.PASSES).map((name) => ({ name })) };
  expect(pipelineDrift(graph, notes)).toEqual([]);
});

it("highlights code without changing a character", () => {
  const ts = `// A comment
import { Engine } from "cesium";
const engine: Engine = await Engine.create({ count: 3 });
const name = \`a \${engine} b\`;
class A<T> extends B { private x?: number = 1; }`;
  const shell = `# A comment
node bench/run.mjs baseline --tier full --note "RTX"`;
  const json = `{ "a": [1, true, null], "b": "c" }`;
  for (const [code, language] of [
    [ts, "ts"],
    [ts, "js"],
    [shell, "shell"],
    [json, "json"],
    ["plain × text", "text"],
  ] as const) {
    const tokens = highlight(code, language);
    expect(tokens.map((t) => t.text).join("")).toBe(code);
  }
  const kinds = new Set(highlight(ts, "ts").map((t) => t.kind));
  expect(kinds).toEqual(
    new Set([
      undefined,
      "comment",
      "keyword",
      "string",
      "number",
      "type",
      "property",
    ]),
  );
});

/** The comparison's names, as api/surface.txt writes them. */
const surfaceNames = () =>
  readSurfaceOnce().entries.flatMap((e) =>
    e.names.map((n) => (e.entry === "." ? n.name : `${e.entry}:${n.name}`)),
  );

const rowNext = (row: (typeof API_ROWS)[number]) => [
  ...(row.next ?? []),
  ...(row.supporting ?? []),
];

it("reads 1.x's public names from its source", () => {
  const { names, total, version } = readOneXOnce();
  expect(version).toMatch(/^1\.\d+\.\d+$/);
  expect(total).toBe(names.length);
  // Moved to packages/core, public, private and a widget.
  expect(names).toEqual(
    expect.arrayContaining(["Cartesian3", "Viewer", "Cesium3DTileset", "Math"]),
  );
  expect(names).not.toContain("ShaderProgram");
});

it("maps only 2.0 names that exist", () => {
  const known = new Set(surfaceNames());
  const stale = API_ROWS.flatMap(rowNext).filter((n) => !known.has(n));
  expect(stale).toEqual([]);
});

it("gives every exported 2.0 name a row", () => {
  const mapped = new Set(API_ROWS.flatMap(rowNext));
  const missing = surfaceNames().filter((n) => !mapped.has(n));
  expect(missing).toEqual([]);
});

it("maps only 1.x names and members that exist", () => {
  const { names, files } = readOneXOnce();
  const known = new Set(names);
  const wrong = API_ROWS.flatMap((row) => row.old ?? []).filter((old) => {
    const [name, member] = old.split(".");
    if (!known.has(name!)) {
      return true;
    }
    return (
      member !== undefined &&
      !new RegExp(`\\b${member}\\b`).test(readFileSync(files[name!]!, "utf8"))
    );
  });
  expect(wrong).toEqual([]);
  for (const row of API_ROWS) {
    if (row.family) {
      const pattern = new RegExp(row.family);
      expect(names.some((n) => pattern.test(n))).toBe(true);
    }
  }
});

it("says why a 1.x feature is missing", () => {
  for (const row of API_ROWS) {
    if (row.status === "absent") {
      expect(row.gap, row.note).toBeDefined();
    }
    if (row.gap === "design" || row.gap === "later") {
      expect(row.source, row.note).toBeDefined();
    }
  }
});

const SNIPPETS = join(import.meta.dirname, "../handbook/snippets");

it("compiles the 2.0 snippets against the real types", () => {
  const configPath = join(import.meta.dirname, "../handbook/tsconfig.json");
  const config = ts.parseJsonConfigFileContent(
    ts.readConfigFile(configPath, ts.sys.readFile).config,
    ts.sys,
    join(import.meta.dirname, "../handbook"),
  );
  const files = readdirSync(SNIPPETS)
    .filter((f) => f.endsWith(".next.ts"))
    .map((f) => join(SNIPPETS, f));
  expect(files.length).toBeGreaterThan(10);
  const program = ts.createProgram(files, config.options);
  const errors = files.flatMap((f) =>
    [
      ...program.getSyntacticDiagnostics(program.getSourceFile(f)),
      ...program.getSemanticDiagnostics(program.getSourceFile(f)),
    ].map(
      (d) =>
        `${f.split("/").pop()}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`,
    ),
  );
  expect(errors).toEqual([]);
}, 600_000);

it("checks the 1.x snippets' names against 1.x's source", () => {
  const { names, files } = readOneXOnce();
  const known = new Set(names);
  const wrong: string[] = [];
  for (const file of readdirSync(SNIPPETS).filter((f) =>
    f.endsWith(".1x.txt"),
  )) {
    const text = readFileSync(join(SNIPPETS, file), "utf8");
    for (const [, name, member] of text.matchAll(
      /Cesium\.(\w+)(?:\.(\w+))?/g,
    )) {
      if (!known.has(name!)) {
        wrong.push(`${file}: ${name}`);
      } else if (
        member &&
        !new RegExp(`\\b${member}\\b`).test(readFileSync(files[name!]!, "utf8"))
      ) {
        wrong.push(`${file}: ${name}.${member}`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

it("keeps ion tokens out of the snippets, and links rows to tasks", () => {
  for (const file of readdirSync(SNIPPETS)) {
    const text = readFileSync(join(SNIPPETS, file), "utf8");
    expect(text).not.toMatch(/eyJ[\w-]{10,}/);
  }
  const ids = readdirSync(SNIPPETS).map((f) => f.split(".")[0]);
  for (const row of API_ROWS) {
    if (row.snippet) {
      expect(ids, row.snippet).toContain(row.snippet);
    }
  }
});

it("reads this package's history from git", () => {
  const history = readHistory();
  expect(history.commits).toBeGreaterThan(0);
  expect(history.withAgent).toBeLessThanOrEqual(history.commits);
  expect(history.firstDate <= history.lastDate).toBe(true);
});

it("says something true on every row's 2.0 side", () => {
  for (const row of API_ROWS) {
    if (row.status !== "absent") {
      expect(
        (row.next?.length ?? 0) > 0 || row.nextLabel !== undefined,
        row.note,
      ).toBe(true);
    }
  }
});

it("builds the imagery URLs the comparison says a template covers", () => {
  const url = (template: string) =>
    new UrlTemplateImagery("test", template).tileUrl(3, 5, 7);
  expect(url("https://tile.openstreetmap.org/{z}/{x}/{y}.png")).toBe(
    "https://tile.openstreetmap.org/7/3/5.png",
  );
  expect(url("https://a.example/MapServer/tile/{z}/{y}/{x}")).toBe(
    "https://a.example/MapServer/tile/7/5/3",
  );
  expect(
    url("https://a.example/wmts?TileMatrix={z}&TileRow={y}&TileCol={x}"),
  ).toBe("https://a.example/wmts?TileMatrix=7&TileRow=5&TileCol=3");
  // TMS's flipped row, a WMS bounding box, and a matrix set's names.
  expect(url("https://a.example/tms/{z}/{x}/{reverseY}.png")).toBe(
    "https://a.example/tms/7/3/122.png",
  );
  const geographic = (template: string) =>
    new UrlTemplateImagery("test", template, {
      tilingScheme: TilingScheme.geographic,
    }).tileUrl(3, 1, 2);
  expect(
    geographic(
      "https://a.example/wms?CRS=CRS:84&BBOX={bbox}&WIDTH={width}&HEIGHT={height}",
    ).replace(/(\d+\.\d{6})\d*/g, "$1"),
  ).toBe(
    "https://a.example/wms?CRS=CRS:84&BBOX=-45,0,0,45&WIDTH=256&HEIGHT=256",
  );
  expect(geographic("https://a.example/wmts/{tileMatrix}/{y}/{x}")).toBe(
    "https://a.example/wmts/2/1/3",
  );
});

it("finds images the single file refers to and doesn't hold", () => {
  expect(
    findUnembeddedImages('<img src="data:image/webp;base64,AAAA">'),
  ).toEqual([]);
  expect(
    findUnembeddedImages('a{background:url("data:image/png;base64,A")}'),
  ).toEqual([]);
  expect(findUnembeddedImages('<img src="./shots/a.webp">')).toEqual([
    "./shots/a.webp",
  ]);
  expect(findUnembeddedImages('h("img",{src:"https://x.test/a.png"})')).toEqual(
    ["https://x.test/a.png"],
  );
  expect(findUnembeddedImages("a{background:url(assets/b-1a2b.jpg)}")).toEqual([
    "assets/b-1a2b.jpg",
  ]);
  expect(findUnembeddedImages('const u="./assets/c-1a2b.svg"')).toEqual([
    "./assets/c-1a2b.svg",
  ]);
});

it("shows the catalog's shape and one scene, without its datasets", () => {
  const catalog = readCatalog();
  expect(catalog.scenes).toBeGreaterThan(0);
  expect(catalog.example.id).toBe("osm-philadelphia");
  expect(catalog.render.msaaSamples).toBeDefined();
  expect(JSON.stringify(catalog)).not.toMatch(/"asset"|"license"|\$comment/);
});

it("counts each project's state from its work items", () => {
  expect(
    frontMatter('---\nid: CS-1\ntitle: "A: b"\nneeds: [CS-2, CS-3]\n---\nx'),
  ).toEqual({ id: "CS-1", title: "A: b", needs: ["CS-2", "CS-3"] });
  expect(stateWords({ done: 0, inProgress: 0, total: 3 })).toBe("Planned");
  expect(stateWords({ done: 1, inProgress: 0, total: 3 })).toBe(
    "First slices built",
  );
  expect(stateWords({ done: 2, inProgress: 0, total: 3 })).toBe("Mostly built");
  expect(stateWords({ done: 3, inProgress: 0, total: 3 })).toBe("Built");
  const projects = readProjects();
  // The projects the handbook names are in work/, and are not all "Planned":
  // CS-8, CS-9 and CS-10 each have items merged.
  for (const id of ["CS-8", "CS-9", "CS-10", "CS-12", "CS-16"]) {
    expect(projects[id], id).toBeDefined();
    expect(projects[id]!.total, id).toBeGreaterThan(0);
  }
  for (const id of ["CS-8", "CS-9", "CS-10"]) {
    expect(projects[id]!.done, id).toBeGreaterThan(0);
    expect(projects[id]!.state, id).not.toBe("Planned");
  }
});

it("reads pinned runs from the results store with a verdict and no values", () => {
  const dir = mkdtempSync(join(tmpdir(), "handbook-results-"));
  try {
    const run = (id: string) =>
      writeFileSync(
        join(dir, `${id}.summary.json`),
        JSON.stringify({
          id,
          date: "2026-11-20T10:00:00.000Z",
          purpose: "dev",
          note: "a free-text note that names a private thing",
          machine: "a-private-machine",
          hardware: "A private GPU",
          browser: "A browser 1.2.3",
          baseline: "1.147.0",
          candidate: "2.0@abc",
          validity: { valid: 10, warning: 0, invalid: 0 },
          tags: [],
          scorecard: {
            verdict: "pass",
            primary: {
              label: "CPU per frame",
              geomean: 0.31,
              better: 7,
              worse: 0,
              broken: [],
            },
            guardrails: [{ label: "Settle time", broken: [] }],
          },
        }),
      );
    run("2026-11-20T10-00-00-000Z-m");
    run("2026-11-21T10-00-00-000Z-m");
    // Only the first is pinned; the second names a run that isn't here.
    writeFileSync(
      join(dir, "pins.json"),
      JSON.stringify({
        version: 1,
        pins: {
          "2026-11-20T10-00-00-000Z-m": { pinned: "2026-11-22T08:00:00.000Z" },
          "2026-11-19T10-00-00-000Z-m": { pinned: "2026-11-22T08:00:00.000Z" },
          "../2026-11-20T10-00-00-000Z-m": {
            pinned: "2026-11-22T08:00:00.000Z",
          },
        },
      }),
    );
    const runs = readPinnedRuns({ env: { BENCH_RESULTS: dir } });
    expect(runs.map((r: { id: string }) => r.id)).toEqual([
      "2026-11-20T10-00-00-000Z-m",
      "2026-11-19T10-00-00-000Z-m",
    ]);
    expect(runs[0]!.date).toBe("2026-11-20");
    expect(runs[0]!.pinned).toBe("2026-11-22");
    expect(runs[0]!.verdict).toBe(
      "pass: CPU per frame improved in 7 scenes, worse in none (7 of its scenes moved clearly); no guardrail broken",
    );
    expect(runs[1]!.date).toBeNull();
    expect(runs[1]!.verdict).toMatch(/not in this machine/);
    // Nothing that carries a machine's details or a measured value.
    expect(JSON.stringify(runs)).not.toMatch(
      /private|browser|0\.31|geomean|free-text|"purpose"|"why"/i,
    );
    expect(
      readPinnedRuns({ env: { BENCH_RESULTS: join(dir, "none") } }),
    ).toEqual([]);
    expect(verdictWords(undefined)).toBe("No scorecard");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("gives every tab a header, and warns when a tab's files changed after its check", () => {
  const main = readFileSync("handbook/src/registry.ts", "utf8");
  const ids = [...main.matchAll(/\{ id: "([\w-]+)", label:/g)].map(
    (m) => m[1]!,
  );
  expect(ids.length).toBeGreaterThan(20);
  const tabs = readTabHeadersOnce();
  expect(Object.keys(tabs).sort()).toEqual([...ids].sort());
  for (const id of ids) {
    expect(tabs[id]!.checked, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }
  expect(
    readTabHeaders(undefined, new Date("2026-11-23T12:00:00")).overview,
  ).toBeDefined();
  for (const id of ids) {
    const t = tabs[id]!;
    if (t.drift !== null) {
      expect(t.drift > t.checked, id).toBe(true);
    }
  }
});

it("names only paths that exist in the packages, and no old ones", () => {
  const files = [
    ...globSync("handbook/src/**/*.{ts,tsx}"),
    ...globSync("handbook/snippets/*"),
    "handbook/DESIGN.md",
  ];
  const missing: string[] = [];
  const old: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(
      /(?<![\w./@-])packages\/(?:core|time|frames|crs|measure|ui|cesium)\/[\w./*-]*[\w*]/g,
    )) {
      const path = m[0];
      const found = path.includes("*")
        ? globSync(path).length > 0
        : existsSync(path);
      if (!found) {
        missing.push(`${file}: ${path}`);
      }
    }
    // The folders and entries the seven packages replaced (CS-835, CS-612).
    // A guard test's title still names the old path, and the page quotes it as
    // the test says it (the seam notes in handbook/src/pipeline.ts).
    const quoted = text.replace(
      /\b(?:only in|only by|written only by) src\/\S+/g,
      "",
    );
    for (const m of quoted.matchAll(
      /(?<![\w./@-])(src\/(?:frames|georeference|geometry|transforms?|scene|render|streaming|brep|query|shaders|globe|io|camera)\b[\w./*-]*|widgets\/[\w./]+|packages\/next\b[\w./-]*|`\/proj`|<C>\/proj<\/C>)/g,
    )) {
      old.push(`${file}: ${m[0]}`);
    }
  }
  expect(missing).toEqual([]);
  expect(old).toEqual([]);
});

it("keeps the figures that have no run ID off the tabs", () => {
  // A narrow guard, by design. A general one (any number with ms, MB or %)
  // would fail on the design budgets and limits the tabs state, and on every
  // spike's timings, which tabHeaders marks with `figures`. So this lists the
  // headline figures the review found uncited (CS-1027's fix round); add a
  // line when one is found. The figures from the history notes belong in
  // docs/history/, and the tabs say so in words.
  const uncited = [
    /73% lower|26% lower|56% lower/,
    /21\.4 ms of CPU|30,140 API calls/,
    /at most 0\.2 ms and 34 API calls/,
    /250 to 400 ms/,
    /8\.5 MB against 2\.1 MB/,
    /23\.0 s against 35\.8 s/,
    /0\.008\s+against 1\.x/,
    /11\.9 ms of CPU|2\.3 ms of CPU for 250,000|at most 0\.3 ms|3\.7 ms of GPU|13\.1 ms of GPU/,
  ];
  const found: string[] = [];
  for (const file of globSync("handbook/src/**/*.{ts,tsx}")) {
    const text = readFileSync(file, "utf8").replace(/\s+/g, " ");
    for (const pattern of uncited) {
      if (pattern.test(text)) {
        found.push(`${file}: ${pattern}`);
      }
    }
  }
  expect(found).toEqual([]);
  // The nine tabs that held spike and note timings carry words now (the
  // owner's "Words now, re-measure later"), so none says "figures without a
  // run ID": only the Dyno tab's noise observations do.
  const tabs = readTabHeadersOnce();
  for (const id of [
    "breps",
    "tessellation",
    "transform-graph",
    "rendering",
    "clipping",
    "shading",
    "shadows",
    "selection",
    "specs",
  ]) {
    expect(tabs[id]!.figures, id).toBeNull();
  }
  // The figures taken out of those tabs can't come back. Scoped to the nine
  // files and to the exact numbers, so it isn't brittle: a design budget or a
  // limit on those tabs is a different number. Add a line when one returns.
  const removed = [
    /\b53 ms\b|\b44 ms\b|720\s*(?:–|to|-)\s*770|\b373,000 triangles at 1 mm, in\b/,
    /0\.74 ms|157 ms|180\s*(?:–|to)\s*240 ms|115\s*(?:–|to)\s*120 ms/,
    /8\.67 ms|4\.37 ms|6\.9 ms against 10\.0|2\.75 ms|2\.09 and 2\.45/,
    /244 ms|641 ms|160 to 190 ms|250 to 310 ms|0\.03 to 0\.06 ms/,
    /About 40 ms|About 325 ms|About 0\.7 ms|0\.06 to 0\.96 ms|about 4 µs/,
    /about 0\.2 ms|about 45 ms|5 to 7% slower|236 ms|57 to 67 ms|145 to 220 ms/,
    /\+12\.5|\+38\.5|\+10\.1 \/|1\.23–1\.62/,
    /7 s of a 25 s|70 and 90 ms against 146/,
  ];
  const back: string[] = [];
  for (const id of [
    "breps",
    "tessellation",
    "transformGraph",
    "rendering",
    "clipping",
    "shading",
    "shadows",
    "selection",
    "specs",
  ]) {
    const text = readFileSync(`handbook/src/tabs/${id}.tsx`, "utf8").replace(
      /\s+/g,
      " ",
    );
    for (const pattern of removed) {
      if (pattern.test(text)) {
        back.push(`${id}: ${pattern}`);
      }
    }
  }
  expect(back).toEqual([]);
});

it("writes the API reference from the umbrella package, so it isn't empty (CS-1145)", () => {
  const dir = mkdtempSync(join(tmpdir(), "handbook-reference-"));
  try {
    const { reference, file } = writeHandbookReference(process.cwd(), dir);
    expect(file).toBe(join(dir, "reference.json"));
    expect(reference.symbols.length).toBeGreaterThan(100);
    const written = JSON.parse(readFileSync(file, "utf8")) as {
      symbols: { id: string }[];
    };
    expect(written.symbols.map((s) => s.id)).toContain("Engine");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Git for Windows checks text out with CRLF (`* text=auto`): every reader of a
// checked-in text file on the Docs path takes either line ending (CS-1705).
const crlf = (text: string) => text.replace(/\r?\n/g, "\r\n");

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "handbook-crlf-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

it("reads api/surface.txt with CRLF line endings, as with LF", () => {
  const lf =
    "entry\tname\tkind\ttier\n.\tEngine\tclass\tstable\ntime\tJulian\tclass\tbeta\n";
  const read = (text: string) => {
    const root = fixture({ "api/surface.txt": text });
    try {
      return readSurface(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const surface = read(crlf(lf));
  expect(surface).toEqual(read(lf));
  expect(surface.total).toBe(2);
  expect(surface.entries[0]!.names).toEqual([
    { name: "Engine", kind: "class", tier: "stable" },
  ]);
  // The tier keeps no carriage return: it is a key of the tier table.
  expect(Object.keys(surface.tiers).sort()).toEqual(["beta", "stable"]);
});

it("reads work files' front matter with CRLF line endings, as with LF", () => {
  const text = '---\nid: CS-1\ntitle: "A: b"\nneeds: [CS-2, CS-3]\n---\nbody\n';
  expect(frontMatter(crlf(text))).toEqual(frontMatter(text));
  expect(frontMatter(crlf(text))).toEqual({
    id: "CS-1",
    title: "A: b",
    needs: ["CS-2", "CS-3"],
  });
  const item = (id: string, state: string) =>
    crlf(`---\nid: ${id}\nstate: ${state}\nproject: CS-10\n---\n`);
  const root = fixture({
    "work/projects/CS-10-p.md": crlf('---\nid: CS-10\ntitle: "P"\n---\n'),
    "work/items/CS-11-a.md": item("CS-11", "done"),
    "work/items/CS-12-b.md": item("CS-12", "planned"),
  });
  try {
    expect(readProjects(root)["CS-10"]).toMatchObject({
      title: "P",
      total: 2,
      done: 1,
      planned: 1,
      state: "Mostly built",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("writes data.json before the font, and a font that can't be provided is a warning unless asked for", async () => {
  // generate() needs the whole checkout, so its order is read from the source.
  const source = readFileSync(
    join(import.meta.dirname, "../scripts/handbookData.mjs"),
    "utf8",
  );
  const write = source.indexOf("writeFileSync(outFile");
  const font = source.indexOf("await provideExportFont(outDir");
  expect(write).toBeGreaterThan(0);
  expect(font).toBeGreaterThan(write);

  const failing = () => Promise.reject(new Error("HTTP 407 from the proxy"));
  const warn = vi.fn();
  await provideExportFont("out", { provide: failing, warn });
  expect(warn).toHaveBeenCalledOnce();
  expect(String(warn.mock.calls[0]![0])).toMatch(
    /407 from the proxy.*node scripts\/handbookData\.mjs --no-bundles --require-font/,
  );
  await expect(
    provideExportFont("out", { provide: failing, warn, requireFont: true }),
  ).rejects.toThrow(/font isn't available: HTTP 407/);
  await expect(
    provideExportFont("out", { provide: () => Promise.resolve(), warn }),
  ).resolves.toBeUndefined();
});
