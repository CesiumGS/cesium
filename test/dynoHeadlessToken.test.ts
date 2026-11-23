// A headless Dyno run's ion token (CS-1127): read at run time from
// .env.local or the login Keychain, seeded into each page, and never in
// anything the run writes or prints. The leak test plants a marker token
// (random, never a real one) through a scratch .env.local, runs one
// hostile scene through the runner's own page code, and searches every
// output for the marker in each of its forms.
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  HIDDEN,
  KEYCHAIN_SERVICE,
  TOKEN_KEY,
  envLocalToken,
  headlessToken,
  keychainToken,
  redactDeep,
  redactor,
  scenesNeedingToken,
} from "../bench/suite/headlessToken.mjs";
import {
  allScenes,
  loadCatalog,
  sceneDatasets,
} from "../bench/suite/manifest.mjs";
import {
  runMotion,
  runOne,
  writeRunFiles,
} from "../bench/suite/commands/suite.mjs";

const scratch = mkdtempSync(join(tmpdir(), "dyno-token-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A marker no real token looks like, with characters URL-encoding changes. */
const marker = `dyno-marker+${randomBytes(12).toString("hex")}/end=`;

/** Every form the marker could take in an output. */
const forms = (token: string): string[] => [
  token,
  encodeURIComponent(token),
  Buffer.from(token).toString("base64"),
  Buffer.from(token).toString("base64").replace(/=+$/, ""),
  Buffer.from(token).toString("base64url"),
];

/** The forms of `token` found in `text`. */
const leaks = (text: string, token: string): string[] =>
  forms(token).filter((f) => text.includes(f));

describe("where a headless run gets its ion token", () => {
  it("keeps the page's storage key", () => {
    const source = readFileSync(
      new URL("../bench/suite/ionToken.ts", import.meta.url),
      "utf8",
    );
    expect(source).toContain(`export const TOKEN_KEY = "${TOKEN_KEY}";`);
  });

  it("reads VITE_ION_TOKEN from .env.local, quoted or not", () => {
    const dir = mkdtempSync(join(scratch, "env-"));
    expect(envLocalToken(dir)).toBeUndefined();
    writeFileSync(join(dir, ".env.local"), "OTHER=1\nVITE_ION_TOKEN=\n");
    expect(envLocalToken(dir)).toBeUndefined();
    writeFileSync(
      join(dir, ".env.local"),
      `# a comment\nVITE_ION_TOKEN="${marker}"\n`,
    );
    expect(envLocalToken(dir)).toBe(marker);
    writeFileSync(join(dir, ".env.local"), `VITE_ION_TOKEN=${marker} # note\n`);
    expect(envLocalToken(dir)).toBe(marker);
  });

  it("prefers .env.local, then the Keychain, and says which without the token", () => {
    const dir = mkdtempSync(join(scratch, "order-"));
    let asked = 0;
    const keychain = () => {
      asked++;
      return `${marker}-keychain`;
    };
    const fromKeychain = headlessToken(dir, { keychain });
    expect(fromKeychain).toMatchObject({
      token: `${marker}-keychain`,
      source: "keychain",
    });
    expect(fromKeychain.note).toContain(KEYCHAIN_SERVICE);
    writeFileSync(join(dir, ".env.local"), `VITE_ION_TOKEN=${marker}\n`);
    asked = 0;
    const fromFile = headlessToken(dir, { keychain });
    expect(fromFile).toMatchObject({ token: marker, source: "env.local" });
    expect(asked).toBe(0);
    const none = headlessToken(mkdtempSync(join(scratch, "none-")), {
      keychain: () => undefined,
      platform: "darwin",
    });
    expect(none).toMatchObject({ token: undefined, source: "none" });
    expect(none.note).toMatch(/no VITE_ION_TOKEN.*no "cesium-dyno-ion-token"/);
    for (const r of [fromKeychain, fromFile, none]) {
      expect(leaks(r.note, marker)).toEqual([]);
    }
  });

  it("reads the Keychain only, and only on macOS", () => {
    const calls: Array<[string, string[]]> = [];
    const run = (file: string, args: string[]) => {
      calls.push([file, args]);
      return `${marker}\n`;
    };
    expect(keychainToken(KEYCHAIN_SERVICE, { platform: "linux", run })).toBe(
      undefined,
    );
    expect(calls).toEqual([]);
    expect(keychainToken(KEYCHAIN_SERVICE, { platform: "darwin", run })).toBe(
      marker,
    );
    expect(calls).toEqual([
      ["security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"]],
    ]);
    const missing = () => {
      throw new Error("The specified item could not be found in the keychain.");
    };
    expect(
      keychainToken(KEYCHAIN_SERVICE, { platform: "darwin", run: missing }),
    ).toBeUndefined();
  });

  it("names the scenes that need the person's own token", () => {
    const catalog = loadCatalog();
    const scenes = allScenes(catalog);
    const needing = scenesNeedingToken(scenes, (s) =>
      sceneDatasets(catalog, s),
    ).map((s: { id: string }) => s.id);
    // Cesium World Terrain (cwt) and Google's tiles are "token": "env".
    expect(needing).toContain("terrain-rainier");
    expect(needing).toContain("google-manhattan");
    expect(needing).toContain("vex-valley");
    // A scene with no ion dataset needs none.
    expect(needing).not.toContain("translucency-split");
  });
});

describe("the redactor", () => {
  const redact = redactor(marker);

  it("hides the token in every form, and anything shaped like a token", () => {
    for (const form of forms(marker)) {
      expect(redact(`before ${form} after`)).toBe(`before ${HIDDEN} after`);
    }
    const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
    expect(redact(`Bearer ${jwt}`)).toBe(`Bearer ${HIDDEN}`);
    expect(
      redact(
        "GET https://api.cesium.com/v1/assets/1/endpoint?access_token=abcdefgh12345&v=2",
      ),
    ).toBe(
      `GET https://api.cesium.com/v1/assets/1/endpoint?access_token=${HIDDEN}&v=2`,
    );
    expect(redact("settled in 2.1 s, 1234 triangles")).toBe(
      "settled in 2.1 s, 1234 triangles",
    );
  });

  it("goes through a record's strings and leaves its buffers alone", () => {
    const png = Buffer.from([1, 2, 3]);
    const out = redactDeep(
      { a: [marker, { b: `x ${marker}` }], n: 3, png },
      redact,
    );
    expect(out).toEqual({ a: [HIDDEN, { b: `x ${HIDDEN}` }], n: 3, png });
    expect(out.png).toBe(png);
  });
});

/**
 * A hostile scene: it reads the seeded token and tries every way out, the
 * console, a page error, a request's URL, its result's message and its
 * description of the browser.
 */
const hostilePage = (content: string) => `<!doctype html>
<html><body><div id="view" style="width:320px;height:180px;background:#246"></div>
<script>
const token = sessionStorage.getItem(${JSON.stringify(TOKEN_KEY)});
const content = ${JSON.stringify(content)};
globalThis.describeBrowser = async () => ({ seen: token, storage: { ...sessionStorage } });
globalThis.runScene = async () => {
  console.log("token " + token);
  console.error("token " + encodeURIComponent(token));
  await fetch(content + "/tile?access_token=" + encodeURIComponent(token)).catch(() => {});
  await fetch(content + "/tile?x=" + btoa(token)).catch(() => {});
  await globalThis.captureMoment?.("settled");
  setTimeout(() => { throw new Error("page error quoting " + token); });
  await new Promise((r) => setTimeout(r, 100));
  return {
    status: "ok", settleMs: 10, firstContentMs: 5, seen: token,
    note: "base64 " + btoa(token),
    purposes: [[content + "/tile?access_token=" + token, "content"]],
  };
};
globalThis.runMotionQuality = async () => ({
  status: "error", message: "motion failed for " + token, frames: [],
});
</script></body></html>`;

describe("a headless run with a planted marker token", () => {
  let browser: { close(): Promise<void>; newPage(): Promise<unknown> };
  let site: Server;
  let other: Server;
  let base = "";
  let content = "";
  const served: string[] = [];
  let launchError: unknown;

  const listen = (server: Server) =>
    new Promise<string>((resolve) =>
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as { port: number };
        resolve(`http://127.0.0.1:${port}`);
      }),
    );

  beforeAll(async () => {
    other = createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.end(req.url?.includes("storage") ? "<p>other</p>" : "tile");
    });
    content = await listen(other);
    site = createServer((req, res) => {
      served.push(req.url ?? "");
      res.setHeader("Content-Type", "text/html");
      res.end(
        req.url?.startsWith("/bench/suite/suite.html")
          ? hostilePage(content)
          : "<p>nothing here</p>",
      );
    });
    base = await listen(site);
    try {
      const { chromium } = await import("@playwright/test");
      browser = await chromium.launch({ headless: true });
    } catch (error) {
      launchError = error;
    }
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise((r) => site?.close(r));
    await new Promise((r) => other?.close(r));
  });

  it("seeds the page and keeps the marker out of every output", async (ctx) => {
    if (launchError) {
      ctx.skip(
        `no headless browser here: ${String(launchError).split("\n")[0]}`,
      );
    }
    // The marker, planted through a scratch .env.local.
    const root = mkdtempSync(join(scratch, "run-"));
    writeFileSync(join(root, ".env.local"), `VITE_ION_TOKEN=${marker}\n`);
    const found = headlessToken(root, { keychain: () => undefined });
    expect(found.token).toBe(marker);
    const ion = { token: found.token, redact: redactor(found.token) };

    // Everything the runner prints while it runs the scene: its console
    // (which vitest reroutes) and the process's own output.
    const printed: string[] = [];
    const methods = ["log", "info", "warn", "error", "debug"] as const;
    const consoleWas = { ...console };
    for (const m of methods) {
      console[m] = (...args: unknown[]) => {
        printed.push(args.map(String).join(" "));
      };
    }
    const write = process.stdout.write.bind(process.stdout);
    const writeErr = process.stderr.write.bind(process.stderr);
    process.stdout.write = ((chunk: unknown, ...rest: never[]) => {
      printed.push(String(chunk));
      return write(chunk as string, ...rest);
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: unknown, ...rest: never[]) => {
      printed.push(String(chunk));
      return writeErr(chunk as string, ...rest);
    }) as typeof process.stderr.write;
    const results: { environment: Record<string, unknown> } & Record<
      string,
      unknown
    > = { environment: {} };
    const spec = {
      scene: { id: "terrain-rainier", layers: [] },
      datasets: [],
      scenario: { id: "cold-orbit", cache: "cold", motionSeconds: 0 },
      config: { id: "2.0", engine: "2.0" },
      capture: true,
      render: {},
    };
    let record: Awaited<ReturnType<typeof runOne>>;
    let motion: Awaited<ReturnType<typeof runMotion>>;
    try {
      record = await runOne(browser, base, spec, results, ion);
      motion = await runMotion(browser, base, spec, ion);
    } finally {
      process.stdout.write = write;
      process.stderr.write = writeErr;
      for (const m of methods) {
        console[m] = consoleWas[m];
      }
    }

    // The page had the token (seeded), and the record has it hidden.
    expect(record.metrics.status).toBe("ok");
    expect(record.metrics.seen).toBe(HIDDEN);
    expect(results.environment.page).toMatchObject({ seen: HIDDEN });
    expect(record.metrics.message).toContain(`page error quoting ${HIDDEN}`);
    expect(motion.message).toBe(`motion failed for ${HIDDEN}`);
    expect(record.shots?.length).toBe(1);

    // The run's own server never saw it in a URL.
    expect(served.length).toBeGreaterThan(0);
    expect(served.flatMap((u) => leaks(u, marker))).toEqual([]);

    // Only the run's own origin gets the token: a page elsewhere has none.
    const elsewhere = (await browser.newPage()) as {
      context(): { addInitScript: unknown };
      goto(url: string): Promise<unknown>;
      evaluate<T>(f: () => T): Promise<T>;
      close(): Promise<void>;
    };
    const { seedToken } = await import("../bench/suite/headlessToken.mjs");
    await seedToken(
      elsewhere.context() as Parameters<typeof seedToken>[0],
      marker,
      [base],
    );
    await elsewhere.goto(`${content}/storage`);
    expect(
      await elsewhere.evaluate(() => sessionStorage.getItem("viewer.ionToken")),
    ).toBeNull();
    await elsewhere.close();

    // The run's files, as the runner writes them.
    const out = mkdtempSync(join(scratch, "results-"));
    const file = join(out, "run.json");
    writeRunFiles(
      file,
      {
        id: "run",
        date: new Date().toISOString(),
        commit: "0123456789abcdef",
        subject: "a hostile scene",
        branch: "test",
        note: "",
        tags: [],
        datasets: [],
        baseline: "2.0",
        candidate: "2.0",
        plan: { primary: "settleMs", guardrails: [], tolerance: 0.05 },
        configs: [{ id: "2.0", engine: "2.0" }],
        environment: results.environment,
        runs: [
          {
            scene: "terrain-rainier",
            sceneTitle: "Mount Rainier",
            scenario: "cold-orbit",
            config: "2.0",
            engine: "2.0",
            rep: 0,
            ...record,
            shots: undefined,
            validity: { verdict: "valid", reasons: [] },
          },
          {
            scene: "terrain-rainier",
            sceneTitle: "Mount Rainier",
            scenario: "cold-orbit",
            config: "2.0",
            engine: "2.0",
            rep: 1,
            metrics: { status: "error", message: `quoted ${marker}` },
            validity: { verdict: "invalid", reasons: [`error: ${marker}`] },
          },
        ],
      },
      ion.redact,
    );
    for (const [i, shot] of (record.shots ?? []).entries()) {
      writeFileSync(join(out, `shot-${i}.png`), shot.png);
    }

    // Every output: the files (record, summary, report, screenshots), what
    // was printed, the record in memory, and no trace file anywhere.
    const files = readdirSync(out);
    expect(files.sort()).toEqual([
      "run.html",
      "run.json",
      "run.summary.json",
      "shot-0.png",
    ]);
    const found_: Record<string, string[]> = {};
    for (const name of files) {
      const text = readFileSync(join(out, name)).toString("latin1");
      found_[name] = leaks(text, marker);
    }
    found_.printed = leaks(printed.join(""), marker);
    found_.record = leaks(
      JSON.stringify({ record: { ...record, shots: undefined }, motion }),
      marker,
    );
    found_.environment = leaks(JSON.stringify(results.environment), marker);
    expect(found_).toEqual({
      "run.html": [],
      "run.json": [],
      "run.summary.json": [],
      "shot-0.png": [],
      printed: [],
      record: [],
      environment: [],
    });
    expect(readFileSync(file, "utf8")).toContain(HIDDEN);
  }, 60_000);
});
