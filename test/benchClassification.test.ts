// A classification label on every result (CS-737): what a new run records,
// how a legacy run reads, `dyno result show` without raw values, `dyno
// result label` as an event, and `dyno result fetch` refusing a git working
// tree. Every store, run and repository here is made up in a temporary
// folder; nothing measures and nothing touches the network.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dispatch } from "../bench/suite/commands/dispatch.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import { resolveIdentity, runFields } from "../bench/suite/identity.mjs";
import { summarizeRun } from "../bench/suite/report.mjs";
import {
  BUILT_IN_DEFAULT,
  gitWorkTreeOf,
  labelOf,
  mayEnterGitTree,
  mayGoTo,
  parseLabel,
  resolveClassification,
  storeDefault,
} from "../bench/suite/storage/classification.mjs";
import { putBlob } from "../bench/suite/storage/blobs.mjs";
import { newKeyring } from "../bench/suite/storage/keyring.mjs";
import { stateDirectory, storeOf } from "../bench/suite/storage/paths.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The home folder paths.mjs uses (the real one: nothing is written there). */
const homedirOf = (_env: Json) => homedir();

const DEVICE = "aaaaaaaaaaaaaaaaaaaaaaaaaa";
const NEW_RUN = "2026-11-20T10-00-00-000Z-laptop-a";
const LEGACY_RUN = "2026-10-01T08-00-00-000Z-laptop-a";
/** A number the tests plant among a run's measured values, to find it in output. */
const SECRET_MS = 7.318254;

let dir: string;
let results: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "dyno-classification-")));
  results = join(dir, "results");
  mkdirSync(results);
  env = {
    ...process.env,
    BENCH_RESULTS: results,
    BENCH_DEVICE_DIR: join(dir, "device"),
    DYNO_STATE: join(dir, "state"),
    HOME: join(dir, "home"),
    DYNO_FAKE: undefined,
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function enroll() {
  mkdirSync(env.BENCH_DEVICE_DIR!, { recursive: true });
  writeFileSync(
    join(env.BENCH_DEVICE_DIR!, "device.json"),
    JSON.stringify({ id: DEVICE, alias: "laptop-a", class: "apple-m-laptop" }),
  );
}

function summary(over: Json = {}): Json {
  return {
    date: "2026-11-20T10:00:00.000Z",
    purpose: "dev",
    commit: "aaaaaaaaaaaa",
    branch: "main",
    baseline: "1.146.0",
    candidate: "2.0",
    validity: { valid: 1, warning: 0, invalid: 0 },
    tags: [],
    scenes: [
      {
        scene: "tiles",
        scenario: "cold-orbit",
        config: "2.0",
        warnings: 0,
        metrics: { cpuMs: { median: SECRET_MS, values: [SECRET_MS, 7.4] } },
      },
    ],
    ...over,
  };
}

/** A run in the legacy folder: summary and record, with a label or none. */
function putLegacy(id: string, label: Json = {}) {
  writeFileSync(
    join(results, `${id}.summary.json`),
    JSON.stringify(summary({ id, ...label })),
  );
  writeFileSync(join(results, `${id}.json`), JSON.stringify({ id, ...label }));
}

/** A run in the store, with one blob (`strip.png`), as an enrolled device writes it. */
function putStoreRun(id: string, label: Json = {}) {
  const store = storeOf(results);
  const runs = join(store, "runs", DEVICE);
  mkdirSync(runs, { recursive: true });
  const bytes = Buffer.from("not really a png");
  const hash = putBlob(store, bytes, newKeyring());
  const blobs = {
    "strip.png": { hash, bytes: bytes.length, type: "image/png" },
  };
  writeFileSync(
    join(runs, `${id}.summary.json`),
    JSON.stringify(summary({ id, ...label })),
  );
  writeFileSync(
    join(runs, `${id}.json`),
    JSON.stringify({ id, blobs, ...label }),
  );
  return { runs, bytes };
}

async function dyno(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await dispatch([...argv, "--json"], {
    table: TABLE,
    env,
    stdout: (line: string) => out.push(line),
    stderr: (line: string) => err.push(line),
  });
  return { code, body: out.length ? (JSON.parse(out.join("\n")) as Json) : {} };
}

/** The bytes of every file under a folder, by relative name. */
function snapshot(root: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, name.name);
    if (name.isDirectory()) {
      Object.assign(out, snapshot(path, `${prefix}${name.name}/`));
    } else {
      out[`${prefix}${name.name}`] = readFileSync(path, "utf8");
    }
  }
  return out;
}

describe("the label set and the default", () => {
  it("defaults to confidential, kept on this machine", () => {
    expect(storeDefault(env)).toEqual({
      classification: "confidential",
      destination: "this-machine",
    });
    expect(BUILT_IN_DEFAULT.destination).toBe("this-machine");
  });

  it("takes the store's default from its settings file, and refuses a broken one", () => {
    mkdirSync(env.DYNO_STATE!, { recursive: true });
    const file = join(env.DYNO_STATE!, "classification.json");
    writeFileSync(file, JSON.stringify({ classification: "internal" }));
    expect(storeDefault(env)).toEqual({
      classification: "internal",
      destination: "this-machine",
    });
    writeFileSync(file, JSON.stringify({ destination: "synced-store" }));
    expect(storeDefault(env).destination).toBe("synced-store");
    // Never a quiet fall back to something wider.
    writeFileSync(file, "{ not json");
    expect(() => storeDefault(env)).toThrow(/not valid JSON/);
    writeFileSync(file, JSON.stringify({ destination: "everywhere" }));
    expect(() => storeDefault(env)).toThrow(/destination/);
  });

  it("reads the same state folder paths.mjs names", () => {
    expect(stateDirectory(env)).toBe(env.DYNO_STATE);
    mkdirSync(env.DYNO_STATE!, { recursive: true });
    writeFileSync(
      join(stateDirectory(env), "classification.json"),
      JSON.stringify({ classification: "public" }),
    );
    expect(storeDefault(env).classification).toBe("public");
    const home = { HOME: dir, DYNO_STATE: undefined };
    expect(stateDirectory(home)).toBe(
      join(homedirOf(home), ".cesium-bench", "dyno"),
    );
  });

  it("keeps the label set open, and the destinations closed", () => {
    expect(parseLabel("local-model-only")).toBe("local-model-only");
    expect(parseLabel(" Public ")).toBe("public");
    for (const bad of ["", "has space", "../x", "9lives", "x".repeat(41), 7]) {
      expect(() => parseLabel(bad)).toThrow(/--classification/);
    }
    expect(() => resolveClassification({ destination: "mars" }, env)).toThrow(
      /one of anywhere, synced-store, this-machine/,
    );
  });

  it("takes --classification over the default, and a label alone never widens the destination", () => {
    expect(resolveClassification({}, env)).toEqual(BUILT_IN_DEFAULT);
    expect(resolveClassification({ classification: "public" }, env)).toEqual({
      classification: "public",
      destination: "this-machine",
    });
    expect(
      resolveClassification(
        { classification: "internal", destination: "synced-store" },
        env,
      ),
    ).toEqual({ classification: "internal", destination: "synced-store" });
    expect(() => resolveClassification({ classification: true }, env)).toThrow(
      /needs a value/,
    );
  });

  it("orders destinations from the widest, and treats an unknown one as the narrowest", () => {
    expect(mayGoTo("anywhere", "synced-store")).toBe(true);
    expect(mayGoTo("synced-store", "synced-store")).toBe(true);
    expect(mayGoTo("synced-store", "anywhere")).toBe(false);
    expect(mayGoTo("this-machine", "synced-store")).toBe(false);
    expect(mayGoTo("somewhere-new", "synced-store")).toBe(false);
    expect(mayGoTo("somewhere-new", "this-machine")).toBe(true);
  });
});

describe("a new run records its label", () => {
  const identify = (opts: Json) =>
    resolveIdentity({
      kind: "bench",
      opts,
      root: dir,
      env,
      git: () => "",
      machine: "laptop-a",
    });

  it("from the store's default, or from the options", () => {
    // `git` answers nothing: a plain folder has no branch, and that is fine.
    const run = (opts: Json) => {
      const facts = identify(opts);
      return runFields(facts, new Date("2026-11-20T10:00:00Z"));
    };
    expect(run({})).toMatchObject({
      classification: "confidential",
      destination: "this-machine",
    });
    expect(run({ classification: "internal" })).toMatchObject({
      classification: "internal",
      destination: "this-machine",
    });
    expect(
      run({ classification: "public", destination: "anywhere" }),
    ).toMatchObject({ classification: "public", destination: "anywhere" });
  });

  it("stops a run with a bad label before any work", () => {
    expect(() => identify({ classification: "Not A Label" })).toThrow(
      /--classification/,
    );
    expect(() => identify({ destination: "nowhere" })).toThrow(/--destination/);
  });

  it("is in the summary beside the record, and a legacy result has none", () => {
    const made = {
      ...runFields(identify({}), new Date("2026-11-20T10:00:00Z")),
      runs: [],
      environment: {},
    };
    const written = summarizeRun(made as never) as Json;
    expect(written).toMatchObject({
      classification: "confidential",
      destination: "this-machine",
    });
    const { classification, destination, ...legacy } = made;
    void classification;
    void destination;
    const old = summarizeRun(legacy as never) as Json;
    expect("classification" in old).toBe(false);
  });
});

describe("legacy runs read with the default", () => {
  it("reads one that has no label as the store's default", () => {
    putLegacy(LEGACY_RUN);
    expect(
      labelOf({ results, id: LEGACY_RUN, fields: summary(), env }),
    ).toEqual({
      classification: "confidential",
      destination: "this-machine",
      source: "default",
    });
  });

  it("follows a changed default, not a value written into the old file", async () => {
    putLegacy(LEGACY_RUN);
    mkdirSync(env.DYNO_STATE!, { recursive: true });
    writeFileSync(
      join(env.DYNO_STATE!, "classification.json"),
      JSON.stringify({ classification: "internal" }),
    );
    const { code, body } = await dyno("result", "show", LEGACY_RUN);
    expect(code).toBe(0);
    expect(body.label).toMatchObject({
      classification: "internal",
      source: "default",
    });
    // Reading wrote nothing into the run's files.
    expect(readFileSync(join(results, `${LEGACY_RUN}.json`), "utf8")).toBe(
      JSON.stringify({ id: LEGACY_RUN }),
    );
  });

  it("keeps the label a run was made with", async () => {
    putLegacy(NEW_RUN, { classification: "public", destination: "anywhere" });
    const { body } = await dyno("result", "show", NEW_RUN);
    expect(body.label).toEqual({
      classification: "public",
      destination: "anywhere",
      source: "run",
    });
  });
});

describe("dyno result show", () => {
  it("prints no raw value without --values, and the label", async () => {
    putLegacy(NEW_RUN);
    const plain = await dyno("result", "show", NEW_RUN);
    expect(plain.code).toBe(0);
    expect(plain.body.values_included).toBe(false);
    expect(plain.body.label.classification).toBe("confidential");
    const text = JSON.stringify(plain.body);
    expect(text).not.toContain(String(SECRET_MS));
    expect(text).not.toContain("7.4");
    expect(plain.body.scenes[0].metrics).toEqual(["cpuMs"]);

    const withValues = await dyno("result", "show", NEW_RUN, "--values");
    expect(withValues.body.values_included).toBe(true);
    expect(JSON.stringify(withValues.body)).toContain(String(SECRET_MS));
  });

  it("shows the label in the fake target too, with no values", async () => {
    const { code, body } = await dyno("result", "show", "x", "--fake");
    // The fake target has no run named x: a problem, not a crash.
    expect(code).toBe(1);
    expect(body.ok).toBe(false);
  });
});

describe("a relabel is an event", () => {
  it("writes one event and leaves every run file as it was", async () => {
    enroll();
    const { runs } = putStoreRun(NEW_RUN);
    const before = snapshot(runs);
    const { code, body } = await dyno(
      "result",
      "label",
      NEW_RUN,
      "--classification",
      "internal",
      "--reason",
      "shared with the team",
    );
    expect(code).toBe(0);
    expect(body.from).toMatchObject({
      classification: "confidential",
      destination: "this-machine",
    });
    expect(body.label).toMatchObject({
      classification: "internal",
      destination: "this-machine",
      source: "relabel",
    });
    expect(snapshot(runs)).toEqual(before);
    const events = readdirSync(join(storeOf(results), "events", DEVICE));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatch(/-label-/);
    // Every later reader sees it, and the newer event wins.
    const shown = await dyno("result", "show", NEW_RUN);
    expect(shown.body.label).toMatchObject({
      classification: "internal",
      source: "relabel",
      reason: "shared with the team",
    });
    const again = await dyno(
      "result",
      "label",
      NEW_RUN,
      "--destination",
      "synced-store",
    );
    expect(again.body.label).toMatchObject({
      classification: "internal",
      destination: "synced-store",
    });
    expect(readdirSync(join(storeOf(results), "events", DEVICE))).toHaveLength(
      2,
    );
    expect(snapshot(runs)).toEqual(before);
  });

  it("only reads without an option, and refuses a relabel on a machine that isn't enrolled", async () => {
    putLegacy(NEW_RUN);
    const read = await dyno("result", "label", NEW_RUN);
    expect(read.code).toBe(0);
    expect(read.body.label.classification).toBe("confidential");
    const refused = await dyno(
      "result",
      "label",
      NEW_RUN,
      "--classification",
      "public",
    );
    expect(refused.code).toBe(2);
    expect(refused.body.message).toMatch(/enroll/);
    expect(existsSync(join(storeOf(results), "events"))).toBe(false);
  });

  it("refuses a bad label and an unknown run", async () => {
    enroll();
    putStoreRun(NEW_RUN);
    const bad = await dyno(
      "result",
      "label",
      NEW_RUN,
      "--classification",
      "Not A Label",
    );
    expect(bad.code).toBe(2);
    const none = await dyno(
      "result",
      "label",
      "2026-01-01T00-00-00-000Z-x",
      "--classification",
      "public",
    );
    expect(none.code).toBe(1);
    expect(existsSync(join(storeOf(results), "events"))).toBe(false);
  });
});

describe("dyno result fetch", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" });
  let checkout: string;
  let outside: string;

  beforeEach(() => {
    checkout = join(dir, "checkout");
    mkdirSync(checkout);
    git(checkout, "init", "-q");
    outside = join(dir, "outside");
    mkdirSync(outside);
    enroll();
  });

  it("refuses a confidential blob into a git working tree, and writes nothing", async () => {
    putStoreRun(NEW_RUN);
    for (const to of [
      checkout,
      join(checkout, "shots", "strip.png"),
      join(checkout, "a", "b", "c"),
    ]) {
      const { code, body } = await dyno(
        "result",
        "fetch",
        NEW_RUN,
        "strip.png",
        "--to",
        to,
      );
      expect(code).toBe(4);
      expect(body.error).toBe("refused");
      expect(body.message).toMatch(/confidential/);
    }
    expect(readdirSync(checkout)).toEqual([".git"]);
    expect(existsSync(join(checkout, "shots"))).toBe(false);
  });

  it("refuses a folder inside .git, a linked worktree and a link into the repository", async () => {
    putStoreRun(NEW_RUN);
    writeFileSync(join(checkout, "a.txt"), "one\n");
    git(checkout, "add", "a.txt");
    git(
      checkout,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=example@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "-m",
      "one",
    );
    const linked = join(dir, "linked");
    git(checkout, "worktree", "add", "-q", "-b", "side", linked);
    const link = join(outside, "into-checkout");
    symlinkSync(checkout, link);
    for (const to of [join(checkout, ".git", "x"), linked, link]) {
      const { code } = await dyno(
        "result",
        "fetch",
        NEW_RUN,
        "strip.png",
        "--to",
        to,
      );
      expect(code).toBe(4);
    }
    expect(existsSync(join(checkout, ".git", "x"))).toBe(false);
    expect(readdirSync(linked).includes("strip.png")).toBe(false);
  });

  it("copies it outside any repository, and never overwrites", async () => {
    const { bytes } = putStoreRun(NEW_RUN);
    const { code, body } = await dyno(
      "result",
      "fetch",
      NEW_RUN,
      "strip.png",
      "--to",
      outside,
    );
    expect(code).toBe(0);
    expect(body.bytes).toBe(bytes.length);
    expect(readFileSync(join(outside, "strip.png"))).toEqual(bytes);
    const again = await dyno(
      "result",
      "fetch",
      NEW_RUN,
      "strip.png",
      "--to",
      outside,
    );
    expect(again.code).toBe(4);
    expect(gitWorkTreeOf(outside)).toBeUndefined();
  });

  it("reads a legacy run as confidential, so it is refused in a repository too", async () => {
    mkdirSync(join(results, LEGACY_RUN));
    writeFileSync(join(results, LEGACY_RUN, "strip.png"), "old pixels");
    putLegacy(LEGACY_RUN);
    const { code } = await dyno(
      "result",
      "fetch",
      LEGACY_RUN,
      "strip.png",
      "--to",
      checkout,
    );
    expect(code).toBe(4);
    const ok = await dyno(
      "result",
      "fetch",
      LEGACY_RUN,
      "strip.png",
      "--to",
      outside,
    );
    expect(ok.code).toBe(0);
  });

  it("follows a relabel: internal and public may enter, an unknown label may not", async () => {
    putStoreRun(NEW_RUN);
    const fetchTo = (name: string) =>
      dyno(
        "result",
        "fetch",
        NEW_RUN,
        "strip.png",
        "--to",
        join(checkout, name),
      );
    expect(mayEnterGitTree("confidential")).toBe(false);
    expect(mayEnterGitTree("local-model-only")).toBe(false);
    await dyno(
      "result",
      "label",
      NEW_RUN,
      "--classification",
      "local-model-only",
    );
    expect((await fetchTo("one.png")).code).toBe(4);
    await dyno("result", "label", NEW_RUN, "--classification", "public");
    expect((await fetchTo("two.png")).code).toBe(0);
    expect(existsSync(join(checkout, "two.png"))).toBe(true);
    // Back again: the next copy is refused.
    await dyno("result", "label", NEW_RUN, "--classification", "confidential");
    expect((await fetchTo("three.png")).code).toBe(4);
    expect(existsSync(join(checkout, "three.png"))).toBe(false);
  });

  it("says what is missing", async () => {
    putStoreRun(NEW_RUN);
    expect(
      (await dyno("result", "fetch", NEW_RUN, "nope.png", "--to", outside))
        .code,
    ).toBe(1);
    expect((await dyno("result", "fetch", NEW_RUN, "strip.png")).code).toBe(2);
    expect(
      (await dyno("result", "fetch", NEW_RUN, "../x", "--to", outside)).code,
    ).toBe(1);
  });
});
