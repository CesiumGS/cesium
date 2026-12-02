// Dyno's time to first pixel (CS-1702): the stage analysis of a viewer load,
// the loading state's steps, and the marks the two share.
import { describe, expect, it } from "vitest";
import {
  MARKS,
  analyzeFirstPixel,
  compileRounds,
  firstFrameAfter,
  largestCosts,
  requestLabel,
  routeAsset,
  type FirstPixelMark,
} from "../bench/suite/firstPixel.mjs";
import {
  firstPixelUrl,
  measureFirstPixel,
  routeScene,
} from "../bench/suite/coldStart.mjs";
import {
  MARK,
  endpointAnswered,
  stageAnnouncement,
  stageDetail,
  stageTitle,
  stepKind,
  stepsFor,
} from "../bench/suite/views/loadStages.ts";

const dev = "http://127.0.0.1:4101";
const ion = "https://api.cesium.com";
const assets = "https://assets.ion.cesium.com/75343";

const r = (
  name: string,
  startTime: number,
  responseEnd: number,
  status = 200,
) => ({ name, startTime, responseEnd, status });

/** A load of New York City buildings: 404, then the evaluation token's 200. */
const nyc = () => ({
  asset: "75343",
  marks: { adapter: 600, device: 700, host: 1000, firstFrame: 1100 },
  userMarks: [
    { name: MARKS.hostReady, at: 1000 },
    { name: MARKS.tilesetRoot, at: 2300 },
    { name: MARKS.framed, at: 2310 },
    {
      name: MARKS.firstContent,
      at: 3300,
      detail: {
        samples: 1,
        queued: 2,
        network: 250,
        worker: 8,
        decode: 30,
        uploadWait: 0,
        upload: 5,
      },
    },
  ],
  resources: [
    r(`${dev}/src/index.ts`, 50, 500),
    r(`${dev}/node_modules/.vite/deps/react.js`, 60, 300),
    r(`${dev}/cesium_runtime.wasm`, 400, 520),
    r(`${dev}/node_modules/draco3d/draco_decoder.wasm`, 700, 780),
    r(`${dev}/src/io/ThirdParty/basis_transcoder.wasm`, 710, 800),
    r(`${ion}/v1/assets/2/endpoint?access_token=SECRET`, 1010, 1200),
    r(`${ion}/v1/assets/75343/endpoint?access_token=SECRET`, 1100, 1500, 404),
    r(`${ion}/v1/assets/75343/endpoint?access_token=SECRET`, 1510, 1900, 200),
    r(`${assets}/tileset.json?v=1`, 1950, 2250),
    // Imagery tiles from elsewhere don't count as the first tile.
    r("https://dev.virtualearth.net/tiles/a1.jpg", 2400, 2420),
    r(`${assets}/tiles/0.glb`, 2500, 3100),
    r(`${assets}/tiles/1.glb`, 2510, 3200),
  ],
  frames: [
    [900, 912],
    [1050, 1066],
    [3290, 3300],
    [3310, 3330],
    [3400, 3416],
  ],
  compiles: [
    [720, 760],
    [725, 900],
    [905, 950],
    [960, 990],
    [962, 1010],
  ],
  workers: [
    { file: "worker.ts", created: 650, first: 820 },
    { file: "worker.ts", created: 660, first: 900 },
  ],
});

describe("analyzeFirstPixel", () => {
  it("takes the first pixel from the first submit at or after content", () => {
    const out = analyzeFirstPixel(nyc());
    // The submit at 3290 came before the content (3300); 3310's frame is
    // the first with it, presented at 3330.
    expect(out.metrics.firstPixelMs).toBe(3330);
    expect(out.metrics.skyFrameMs).toBe(1100);
    expect(out.metrics.contentInWorldMs).toBe(3300);
  });

  it("takes the last host-ready mark, the engine the page kept", () => {
    const raw = nyc();
    // StrictMode makes the engine twice in the dev server.
    raw.userMarks = [{ name: MARKS.hostReady, at: 990 }, ...raw.userMarks];
    expect(analyzeFirstPixel(raw).metrics.engineMs).toBe(1000);
  });

  it("names both of ion's round trips for the asset, and counts the rest", () => {
    const out = analyzeFirstPixel(nyc());
    const trips = out.stages.filter((s) => s.id.startsWith("ion:"));
    expect(trips.map((s) => s.status)).toEqual([404, 200]);
    expect(trips[0]).toMatchObject({ from: 1100, to: 1500 });
    expect(out.metrics.ionRoundTrips).toBe(2);
    // Imagery's own endpoint is another asset's.
    expect(out.metrics.ionOtherEndpoints).toBe(1);
  });

  it("splits pipeline compiles into rounds by overlap", () => {
    const out = analyzeFirstPixel(nyc());
    const rounds = out.stages.filter((s) => s.id.startsWith("compile:"));
    expect(rounds.map((s) => [s.from, s.to, s.count])).toEqual([
      [720, 900, 2],
      [905, 950, 1],
      [960, 1010, 2],
    ]);
    expect(out.metrics.pipelineRounds).toBe(3);
  });

  it("reads the root file to its mark, and the first tile beside the root", () => {
    const out = analyzeFirstPixel(nyc());
    const stage = (id: string) => out.stages.find((s) => s.id === id);
    expect(stage("root")).toMatchObject({ from: 1950, to: 2300 });
    // Not the imagery request: the tile under the root's directory.
    expect(stage("tile-fetch")).toMatchObject({ from: 2500, to: 3100 });
    expect(stage("tile-decode-upload")).toMatchObject({ from: 3100, to: 3300 });
    expect(stage("frame")).toMatchObject({ from: 3300, to: 3330 });
    expect(out.firstTiles).toMatchObject({
      network: 250,
      decode: 30,
      upload: 5,
    });
  });

  it("names the three WebAssembly modules and the workers", () => {
    const out = analyzeFirstPixel(nyc());
    const ids = out.stages.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "wasm:cesium-runtime",
        "wasm:Draco",
        "wasm:Basis",
        "workers",
      ]),
    );
    expect(out.stages.find((s) => s.id === "workers")).toMatchObject({
      from: 650,
      to: 820,
      count: 2,
    });
  });

  it("lays the critical path end to end, never going back", () => {
    const out = analyzeFirstPixel(nyc());
    let at = 0;
    for (const phase of out.phases) {
      expect(phase.from).toBe(at);
      expect(phase.to).toBeGreaterThanOrEqual(phase.from);
      at = phase.to;
    }
    expect(out.phases.at(-1)).toMatchObject({
      name: "first frame with content",
      to: 3330,
    });
  });

  it("measures a load with no content as having no first pixel", () => {
    const load = nyc();
    load.userMarks = load.userMarks.filter(
      (m) => m.name !== MARKS.firstContent,
    );
    const out = analyzeFirstPixel(load);
    expect(out.metrics.firstPixelMs).toBeUndefined();
    expect(out.stages.find((s) => s.id === "frame")).toBeUndefined();
  });

  it("keeps no query in the request log (a token may ride in one)", () => {
    const log = analyzeFirstPixel(nyc()).requestLog.map(([name]) => name);
    expect(log.join(" ")).not.toContain("SECRET");
    expect(log).toContain("api.cesium.com/v1/assets/75343/endpoint");
    expect(requestLabel(`${ion}/x?access_token=SECRET`)).toBe(
      "api.cesium.com/x",
    );
  });

  it("a model has no root, tile or ion stages", () => {
    const out = analyzeFirstPixel({
      marks: { adapter: 600, device: 700, host: 1000, firstFrame: 1100 },
      userMarks: [
        { name: MARKS.hostReady, at: 1000 },
        { name: MARKS.firstContent, at: 1400 },
      ],
      resources: [
        r(`${dev}/specs-data/Models/glTF-2.0/Truck/truck.gltf`, 1010, 1300),
      ],
      frames: [[1410, 1430]],
    });
    expect(out.metrics.firstPixelMs).toBe(1430);
    expect(out.stages.some((s) => /^(root|tile|ion)/.test(s.id))).toBe(false);
  });
});

describe("helpers", () => {
  it("groups compiles that overlap, and starts a round when all ended", () => {
    expect(
      compileRounds([
        [0, 10],
        [5, 30],
        [30, 40],
        [31, 35],
      ]),
    ).toEqual([
      { from: 0, to: 30, count: 2 },
      { from: 30, to: 40, count: 2 },
    ]);
    expect(compileRounds([])).toEqual([]);
  });

  it("finds the frame after a time, not one before it", () => {
    const frames: [number, number][] = [
      [10, 20],
      [30, 45],
      [50, 66],
    ];
    expect(firstFrameAfter(frames, 25)).toBe(45);
    expect(firstFrameAfter(frames, 30)).toBe(45);
    expect(firstFrameAfter(frames, 60)).toBeUndefined();
    expect(firstFrameAfter(frames, undefined)).toBeUndefined();
  });

  it("reads the route's asset and names its scene", () => {
    expect(routeAsset("/viewer?asset=75343")).toBe("75343");
    expect(routeAsset("/viewer")).toBeUndefined();
    expect(routeAsset("/viewer?asset=abc")).toBeUndefined();
    expect(routeScene("/viewer?asset=75343")).toBe("dyno-viewer-asset-75343");
    expect(routeScene("/viewer")).toBe("dyno-viewer");
  });

  it("ranks the largest costs by median, leaving the last frame out", () => {
    const loads = [analyzeFirstPixel(nyc())];
    const costs = largestCosts(loads, 3);
    expect(costs).toHaveLength(3);
    expect(costs[0]!.ms).toBeGreaterThanOrEqual(costs[1]!.ms!);
    expect(costs.some((c) => c.id === "frame")).toBe(false);
  });

  it("holds the analysis's marks to the viewer's", () => {
    expect(MARKS).toEqual({
      hostReady: MARK.hostReady,
      loadStart: MARK.loadStart,
      tilesetRoot: MARK.tilesetRoot,
      framed: MARK.framed,
      firstContent: MARK.firstContent,
      laterRound: MARK.laterRound,
    });
  });

  it("reads when the later compile round started, and what started it", () => {
    const raw = {
      ...nyc(),
      userMarks: [
        ...nyc().userMarks,
        { name: MARKS.laterRound, at: 1180, detail: { trigger: "workers" } },
      ] as FirstPixelMark[],
    };
    const stage = analyzeFirstPixel(raw).stages.find(
      (s: { id: string }) => s.id === "later-round",
    );
    expect(stage).toMatchObject({
      from: 1180,
      to: 1180,
      ms: 0,
      trigger: "workers",
      name: "Later compile round starts (workers)",
    });
    // No mark (a base before CS-1720): no stage.
    expect(
      analyzeFirstPixel(nyc()).stages.some(
        (s: { id: string }) => s.id === "later-round",
      ),
    ).toBe(false);
  });
});

describe("the loading state's stages", () => {
  it("marks each step done, current or pending", () => {
    expect(stepsFor("ion", "tileset").map((s) => [s.stage, s.state])).toEqual([
      ["starting", "done"],
      ["ion", "done"],
      ["tileset", "current"],
      ["tiles", "pending"],
    ]);
    expect(stepsFor("tileset", "starting").map((s) => s.state)).toEqual([
      "current",
      "pending",
      "pending",
    ]);
    expect(stepsFor("model", "ready").every((s) => s.state === "done")).toBe(
      true,
    );
  });

  it("names every stage in words, with a line for each but the last", () => {
    for (const stage of [
      "starting",
      "ion",
      "model",
      "tileset",
      "tiles",
    ] as const) {
      expect(stageTitle(stage, "New York City buildings")).not.toBe("");
      expect(stageDetail(stage)).not.toBe("");
    }
    expect(stageTitle("ion", "New York City buildings")).toBe(
      "Asking ion for New York City buildings",
    );
    expect(stageTitle("tiles", "x")).toBe("Loading the first tiles");
  });

  it("loads an iModel as a tileset", () => {
    expect(stepKind({ kind: "imodel" })).toBe("tileset");
    expect(stepKind({ kind: "ion" })).toBe("ion");
  });

  it("takes ion's endpoint as answered on success only", () => {
    const url =
      "https://api.cesium.com/v1/assets/75343/endpoint?access_token=x";
    expect(endpointAnswered({ name: url, responseStatus: 200 }, 75343)).toBe(
      true,
    );
    // The account's token turned away: the evaluation token retries.
    expect(endpointAnswered({ name: url, responseStatus: 404 }, 75343)).toBe(
      false,
    );
    expect(endpointAnswered({ name: url, responseStatus: 401 }, 75343)).toBe(
      false,
    );
    // A browser that doesn't report the status.
    expect(endpointAnswered({ name: url }, 75343)).toBe(false);
    expect(
      endpointAnswered(
        { name: "https://x.test/other", responseStatus: 200 },
        75343,
      ),
    ).toBe(false);
  });

  it("takes only the content asset's own endpoint as its answer", () => {
    const moon =
      "https://api.cesium.com/v1/assets/2684829/endpoint?access_token=x";
    // The Moon's 200 (asked during every load) is not a bad asset's answer.
    expect(
      endpointAnswered({ name: moon, responseStatus: 200 }, 999999999),
    ).toBe(false);
    expect(endpointAnswered({ name: moon, responseStatus: 200 }, 2684829)).toBe(
      true,
    );
    // An id that only starts with the asset's is another asset.
    expect(
      endpointAnswered(
        {
          name: "https://api.cesium.com/v1/assets/753430/endpoint",
          responseStatus: 200,
        },
        75343,
      ),
    ).toBe(false);
  });

  it("says one plain sentence per stage and one when loading ends", () => {
    expect(stageAnnouncement("ion", "ion", "ion asset 9")).toBe(
      "Step 2 of 4: asking ion for asset 9.",
    );
    expect(stageAnnouncement("ion", "ready", "NYC")).toBe("NYC loaded.");
    expect(stageAnnouncement("ion", "closer", "NYC")).toBe(
      "NYC loaded. It draws when you zoom in closer.",
    );
    expect(stageTitle("tileset", "ion asset 9")).toBe(
      "Loading the asset 9 tileset",
    );
    expect(stageTitle("closer", "NYC")).toBe("NYC: loaded");
  });
});

describe("measureFirstPixel's failures", () => {
  const ion = {
    note: "ion token: fake",
    token: "SECRET-TOKEN",
    keys: {},
    redact: (text: string) => text.replaceAll("SECRET-TOKEN", "<token hidden>"),
  };
  /** A load that drew: content at 400 ms, its frame presented at 430 ms. */
  const drew = () => ({
    drew: true,
    errors: [],
    failed: [],
    marks: { adapter: 100, device: 150, host: 200, firstFrame: 250 },
    userMarks: [{ name: "dyno:first-content", at: 400 }],
    resources: [],
    frames: [[410, 430]],
    compiles: [],
    workers: [],
  });
  const run = async (deps: Record<string, unknown>, opts = {}) => {
    const lines: string[] = [];
    const out = await measureFirstPixel(
      { route: "/viewer", reps: 1, "no-warm": true, ...opts },
      {
        root: process.cwd(),
        log: (line: string) => lines.push(line),
        ion,
        deps: {
          chromium: {},
          quiet: async () => ({ waitedMs: 0, cpuPercent: 0, quiet: true }),
          ...deps,
        },
      },
    );
    return { out, lines };
  };

  it("keeps what the dev server measured when the production build fails, and says why", async () => {
    const { out, lines } = await run(
      {
        open: async (kind: string) => {
          if (kind === "build") {
            throw new Error("the build failed: SECRET-TOKEN in assets/a.js");
          }
          return { base: "http://127.0.0.1:1", close: async () => {} };
        },
        coldLoad: async () => drew(),
      },
      { served: "dev,build" },
    );
    // The dev half is a run, valid; the build half is a problem, in words,
    // and in the log, with the token cut out.
    expect(out.runs).toHaveLength(1);
    expect(out.runs[0]).toMatchObject({
      scenario: "cold-dev",
      metrics: { status: "ok", firstPixelMs: 430 },
    });
    expect(out.problems).toEqual([
      "build server didn't start: the build failed: <token hidden> in assets/a.js",
    ]);
    expect(lines.some((l) => l.startsWith("FAILED build server"))).toBe(true);
    expect(lines.join("\n")).not.toContain("SECRET-TOKEN");
  });

  it("makes a load that throws an invalid run with the reason, and goes on", async () => {
    let loads = 0;
    const { out, lines } = await run(
      {
        open: async () => ({
          base: "http://127.0.0.1:1",
          close: async () => {},
        }),
        coldLoad: async () => {
          if (loads++ === 0) {
            throw new Error(
              "page.goto: net::ERR_HTTP_RESPONSE_CODE_FAILURE\nCall log:\n  - navigating",
            );
          }
          return drew();
        },
      },
      { served: "dev", reps: 2 },
    );
    expect(
      out.runs.map(
        (r: { validity: { verdict: string } }) => r.validity.verdict,
      ),
    ).toEqual(["invalid", "valid"]);
    expect(out.runs[0].validity.reasons[0]).toContain(
      "ERR_HTTP_RESPONSE_CODE_FAILURE",
    );
    expect(out.problems).toHaveLength(1);
    expect(lines.some((l) => l.startsWith("FAILED dev /viewer rep 0"))).toBe(
      true,
    );
  });

  it("reports a load that never shows content as invalid, not as an exit", async () => {
    const { out } = await run(
      {
        open: async () => ({
          base: "http://127.0.0.1:1",
          close: async () => {},
        }),
        coldLoad: async () => ({ ...drew(), drew: false, userMarks: [] }),
      },
      { served: "dev" },
    );
    expect(out.runs[0].validity.verdict).toBe("invalid");
    expect(out.runs[0].validity.reasons[0]).toContain("never showed content");
    // And the command fails, saying so.
    expect(out.problems).toEqual([
      "dev /viewer cold rep 0: never showed content within 45 s",
    ]);
  });

  it("opens Dyno's page at the root of a server, with the route as its hash", () => {
    expect(firstPixelUrl("http://x:1", "/viewer?asset=1")).toBe(
      "http://x:1/#/viewer?asset=1",
    );
  });
});
