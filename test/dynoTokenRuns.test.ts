// The ion token through each headless command, end to end (CS-1127): `dyno
// lab`, `dyno suite coldstart`, `dyno suite images` and `dyno suite run`,
// each a child process with a marker token (random, never a real one) as
// VITE_ION_TOKEN, which comes first for every run. Every output is searched
// for the marker in each of its forms: what the command printed, its
// results, Dyno's state folder, the run lock, and for `run` its production
// build and the frozen tree's env file.
//
// These take the GPU and a minute or more (run builds for production and
// waits for a quiet machine), so they run only on request, behind the
// heavy-job gate:
//
//   DYNO_TOKEN_E2E=1 npx vitest run test/dynoTokenRuns.test.ts
//
// `run` and `images` use milk-truck-fleet, a scene with no ion data, so the
// marker never leaves the machine; lab and coldstart load a hostile page
// from the test's own loopback server, which tries every way out.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  HIDDEN,
  parseEnv,
  SHARE_KEY_STORAGE,
  TOKEN_KEY,
} from "../bench/suite/headlessToken.mjs";
import { BUILD_SECRET_NAMES } from "../scripts/buildSecretNames.ts";

const repo = join(import.meta.dirname, "..");
const marker = `dyno-marker+${randomBytes(12).toString("hex")}/end=`;
// The two share keys of CS-359, planted the same way: made-up markers.
const googleMarker = `dyno-google+${randomBytes(12).toString("hex")}/end=`;
const itwinMarker = `dyno-itwin+${randomBytes(12).toString("hex")}/end=`;

const forms = (token: string): string[] => [
  token,
  encodeURIComponent(token),
  Buffer.from(token).toString("base64"),
  Buffer.from(token).toString("base64").replace(/=+$/, ""),
  Buffer.from(token).toString("base64url"),
];
const leaks = (text: string): string[] =>
  [marker, googleMarker, itwinMarker]
    .flatMap(forms)
    .filter((f) => text.includes(f));

/** Every file under `dir`, as latin1 text. */
function filesUnder(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(dir)) {
    return out;
  }
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        if (name !== "node_modules") {
          walk(p);
        }
      } else {
        out.set(p, readFileSync(p).toString("latin1"));
      }
    }
  };
  walk(dir);
  return out;
}

/** The forms of the marker found in each output, only those with any. */
function found(outputs: Record<string, string>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(outputs)
      .map(([name, text]) => [name, leaks(text)] as const)
      .filter(([, hits]) => hits.length),
  );
}

/**
 * A hostile page: it reads the seeded token and tries every way out
 * (console, a page error, a request's URL, its results), and stands in for
 * a Lab harness (`runPrecision`, with a fake WebGPU adapter) and for a
 * Dyno page whose first frame coldstart waits for.
 */
const HOSTILE = `<!doctype html><html><body><canvas id="view"></canvas><script>
const token = sessionStorage.getItem(${JSON.stringify(TOKEN_KEY)});
const shareKeys = ${JSON.stringify(Object.values(SHARE_KEY_STORAGE))}.map((k) => sessionStorage.getItem(k));
Object.defineProperty(navigator, "gpu", { value: { requestAdapter: async () => ({
  info: { vendor: "fake", architecture: "fake", description: "fake" },
  features: new Set(),
}) } });
console.error("token " + token);
console.error("keys " + shareKeys.join(" "));
fetch("/tile?key=" + encodeURIComponent(shareKeys[0] ?? "")).catch(() => {});
console.log("token " + btoa(token ?? ""));
fetch("/tile?access_token=" + encodeURIComponent(token ?? "")).catch(() => {});
setTimeout(() => { throw new Error("page error quoting " + token); });
if (globalThis.__coldStart) { globalThis.__coldStart.marks.firstFrame = performance.now(); }
globalThis.runPrecision = async () => ({ seen: token, note: "base64 " + btoa(token ?? "") });
</script></body></html>`;

const e2e = process.env.DYNO_TOKEN_E2E === "1";

describe.runIf(e2e)("the ion token through each headless command", () => {
  const scratch = mkdtempSync(join(tmpdir(), "dyno-token-runs-"));
  const dirs = {
    state: join(scratch, "state"),
    results: join(scratch, "results"),
    lab: join(scratch, "lab"),
  };
  const lock = join(scratch, "run.lock");
  /** URLs the hostile server saw: the runner's navigations among them. */
  const served: string[] = [];
  let server: Server;
  let base = "";

  // The child's environment: the marker as VITE_ION_TOKEN (first for every
  // run), a scratch state folder, lock and results, and no Keychain.
  const childEnv = () => {
    const env: Record<string, string | undefined> = { ...process.env };
    return {
      ...env,
      VITE_ION_TOKEN: marker,
      VITE_GOOGLE_MAPS_KEY: googleMarker,
      VITE_ITWIN_SHARE_KEY: itwinMarker,
      DYNO_STATE: dirs.state,
      // Never this machine's enrolled device (CS-734).
      BENCH_DEVICE_DIR: join(scratch, "device"),
      DYNO_TOKEN_KEYCHAIN: "off",
      BENCH_LOCK: lock,
      BENCH_RESULTS: dirs.results,
      BENCH_LAB_RESULTS: dirs.lab,
    };
  };

  /**
   * Runs `node bench/dyno.mjs …args`; its output, and the exit status.
   * Asynchronous: the hostile page's server runs in this process.
   */
  const dyno = (
    args: string[],
    timeout = 600_000,
    more: Record<string, string> = {},
  ) =>
    new Promise<{ status: number | null; printed: string }>((resolve) => {
      const child = spawn(process.execPath, ["bench/dyno.mjs", ...args], {
        cwd: repo,
        env: { ...childEnv(), ...more },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let printed = "";
      child.stdout.on("data", (c) => (printed += c));
      child.stderr.on("data", (c) => (printed += c));
      const timer = setTimeout(() => child.kill("SIGTERM"), timeout);
      child.on("close", (status) => {
        clearTimeout(timer);
        resolve({ status, printed });
      });
    });

  /** Every output a command could leave: its own and the shared ones. */
  const outputs = (printed: string, more: string[] = []) => {
    const all: Record<string, string> = { printed };
    for (const dir of [dirs.state, dirs.results, dirs.lab, ...more]) {
      for (const [file, text] of filesUnder(dir)) {
        all[file.slice(scratch.length) || file] = text;
      }
    }
    if (existsSync(lock)) {
      all.lock = readFileSync(lock, "utf8");
    }
    return all;
  };

  beforeAll(async () => {
    for (const d of Object.values(dirs)) {
      mkdirSync(d, { recursive: true });
    }
    server = createServer((req, res) => {
      served.push(req.url ?? "");
      res.setHeader("Content-Type", "text/html");
      res.end(req.url?.startsWith("/tile") ? "" : HOSTILE);
    });
    base = await new Promise<string>((resolve) =>
      server.listen(0, "127.0.0.1", () =>
        resolve(
          `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        ),
      ),
    );
  });

  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    rmSync(scratch, { recursive: true, force: true });
  });

  /** The runner's own requests (its navigations), not the page's. */
  const navigations = () => served.filter((u) => !u.startsWith("/tile"));

  it("dyno lab: seeds the page, hides the token in what it writes", async () => {
    const r = await dyno(["lab", "precision", "--url", base]);
    expect(r.status).toBe(0);
    expect(r.printed).toContain("VITE_ION_TOKEN from the environment");
    const files = [...filesUnder(dirs.lab).values()];
    expect(files.length).toBe(1);
    // The page had the token: its result and its console say so, hidden.
    expect(files[0]).toContain(HIDDEN);
    // …and both share keys (CS-359): the page's console line, hidden.
    expect(files[0]).toContain(`keys ${HIDDEN} ${HIDDEN}`);
    expect(navigations().flatMap(leaks)).toEqual([]);
    expect(found(outputs(r.printed))).toEqual({});
  }, 300_000);

  it("dyno suite coldstart: seeds the page, hides the token in what it writes", async () => {
    const r = await dyno([
      "suite",
      "coldstart",
      "--url",
      base,
      "--route",
      "/hostile",
      "--reps",
      "1",
      "--board",
      "with",
      "--quiet",
      "100",
    ]);
    expect([0, 1]).toContain(r.status);
    expect(r.printed).toContain("VITE_ION_TOKEN from the environment");
    const record = [...filesUnder(dirs.results)].find(
      ([f]) =>
        /\d{4}-\d\d-\d\dT[^/]*\.json$/.test(f) && !f.endsWith(".summary.json"),
    );
    expect(record).toBeDefined();
    // The page's console error quoted the token: kept, hidden.
    expect(record![1]).toContain(`token ${HIDDEN}`);
    // …and both share keys reached the page (CS-359), hidden too.
    expect(record![1]).toContain(`keys ${HIDDEN} ${HIDDEN}`);
    expect(navigations().flatMap(leaks)).toEqual([]);
    expect(found(outputs(r.printed))).toEqual({});
  }, 300_000);

  it("dyno suite coldstart: refuses another machine's server without the flag", async () => {
    const r = await dyno([
      "suite",
      "coldstart",
      "--url",
      "https://bench.example.com",
      "--reps",
      "1",
    ]);
    expect(r.status).toBe(4);
    expect(r.printed).toContain("--allow-remote-token allows it");
    expect(found({ printed: r.printed })).toEqual({});
  }, 120_000);

  it("dyno suite coldstart: refuses another machine's server with only the keys, naming them", async () => {
    const r = await dyno(
      [
        "suite",
        "coldstart",
        "--url",
        "https://bench.example.com",
        "--reps",
        "1",
      ],
      120_000,
      { VITE_ION_TOKEN: "" },
    );
    expect(r.status).toBe(4);
    expect(r.printed).toMatch(
      /the Google Maps key and the iTwin share key go only to pages served from this machine/,
    );
    expect(r.printed).toContain("--allow-remote-token allows it");
    expect(found({ printed: r.printed })).toEqual({});
  }, 120_000);

  it("dyno suite images: seeds the pages, hides the token in what it writes", async () => {
    const r = await dyno(["suite", "images", "--scenes", "milk-truck-fleet"]);
    expect([0, 1]).toContain(r.status);
    expect(r.printed).toContain("VITE_ION_TOKEN from the environment");
    expect(existsSync(join(dirs.results, "images"))).toBe(true);
    expect(found(outputs(r.printed))).toEqual({});
  }, 600_000);

  it("dyno suite run: seeds the pages; the build and the frozen tree hold no token", async () => {
    const r = await dyno([
      "suite",
      "run",
      "--scenes",
      "milk-truck-fleet",
      "--engines",
      "2.0",
      "--reps",
      "1",
      "--scenarios",
      "cold-start",
      "--no-motion-quality",
      "--no-reuse",
      "--no-wait",
      "--note",
      "CS-1127 token test (scratch results)",
    ]);
    expect([0, 1]).toContain(r.status);
    expect(r.printed).toContain("VITE_ION_TOKEN from the environment");
    const tree = join(repo, ".bench", "tree");
    const build = join(tree, "dist-bench");
    expect(existsSync(build)).toBe(true);
    // The frozen tree's env file keeps none of the three names at all.
    const envCopy = join(tree, ".env.local");
    if (existsSync(envCopy)) {
      const kept = parseEnv(readFileSync(envCopy, "utf8"));
      for (const name of BUILD_SECRET_NAMES) {
        expect(Object.hasOwn(kept, name)).toBe(false);
      }
    }
    expect(found(outputs(r.printed, [build]))).toEqual({});
    // One tree, and it reads the keys at run time: the record says the
    // Google key was seeded, not withheld (CS-359).
    // The run's record: the coldstart test's records share the folder.
    const run = [...filesUnder(dirs.results)]
      .filter(
        ([f]) =>
          /\d{4}-\d\d-\d\dT[^/]*\.json$/.test(f) &&
          !f.endsWith(".summary.json"),
      )
      .map(([, text]) => JSON.parse(text))
      .find((r) => r.served === "build");
    expect(run).toBeDefined();
    expect(run.environment.shareKeys).toEqual({
      googleMaps: "seeded",
      itwin: "seeded",
    });
  }, 900_000);
});
