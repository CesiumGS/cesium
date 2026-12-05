// Dyno's sealed, content-addressed results store (CS-734): sealing, blob
// names, the keyring, the union of legacy files and the store, and
// judgments as per-device events. Every store, keyring and run here is made
// up, in a temporary folder; no real key is used.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Keyring,
  ensureKeyring,
  keyringFile,
  newKeyring,
  readKeyring,
  writeKeyring,
} from "../bench/suite/storage/keyring.mjs";
import {
  SealError,
  blobHash,
  open,
  openBlob,
  seal,
  sealBlob,
} from "../bench/suite/storage/seal.mjs";
import {
  ingestDirectory,
  putBlob,
  readBlob,
} from "../bench/suite/storage/blobs.mjs";
import { readOutbox } from "../bench/suite/storage/outbox.mjs";
import {
  findRunAsset,
  findRunFile,
  inside,
  noteWritten,
  runTarget,
  settleAssets,
  unionFiles,
} from "../bench/suite/storage/runs.mjs";
import {
  type StoreEvent,
  foldEvents,
  readEvents,
  writeEvent,
} from "../bench/suite/storage/events.mjs";
import {
  foldPins,
  readAnnotations,
  readTriage,
  reviewState,
  saveAnnotation,
  savePin,
  saveReview,
  legacyTriageAfter,
  planTriage,
  postTriage,
  saveTriage,
  triagePostPatch,
  triageState,
  withReviews,
} from "../bench/suite/storage/judgments.mjs";
import {
  storeExclusion,
  storeOf,
  storeRoot,
} from "../bench/suite/storage/paths.mjs";
import { directoryMiddleware } from "../scripts/vitePluginServeDirectory.ts";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Made-up key bytes from a counter: the same keyring every run, never a real key. */
function counterRandom(seed: number) {
  let n = seed;
  return (size: number) => {
    const b = Buffer.alloc(size);
    for (let i = 0; i < size; i++) {
      b[i] = (n++ * 37 + 11) & 0xff;
    }
    return b;
  };
}

// Two made-up device IDs (CS-733's form: 26 base32 characters).
const DEVICE_A = "aaaaaaaaaaaaaaaaaaaaaaaaaa";
const DEVICE_B = "bbbbbbbbbbbbbbbbbbbbbbbbbb";
const RUN_OLD = "2026-11-01T10-00-00-000Z-laptop-a";
const RUN_A = "2026-11-20T10-00-00-000Z-laptop-a";
const RUN_B = "2026-11-21T10-00-00-000Z-desk-b";

let dir: string;
let results: string;
let store: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dyno-store-"));
  results = join(dir, "results");
  store = join(results, "store");
  mkdirSync(results);
  env = {
    BENCH_RESULTS: results,
    DYNO_STATE: join(dir, "state"),
    BENCH_DEVICE_DIR: join(dir, "device"),
    HOME: join(dir, "home"),
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Enrolls a made-up device for `env` (device.json, as CS-733 writes it). */
function enroll(id: string, alias = "laptop-a") {
  mkdirSync(env.BENCH_DEVICE_DIR!, { recursive: true });
  writeFileSync(
    join(env.BENCH_DEVICE_DIR!, "device.json"),
    JSON.stringify({ id, alias, class: "apple-m-laptop" }),
  );
}

describe("sealing", () => {
  const keyring = newKeyring(counterRandom(1));
  const name = `runs/${DEVICE_A}/${RUN_A}.json.sealed`;
  const record = JSON.stringify({ id: RUN_A, cpuMs: [4.1, 4.2] });

  it("round-trips a record, gzipped, and a blob as it is", () => {
    const sealed = seal(name, record, keyring, { gzip: true });
    expect(open(name, sealed, keyring).toString("utf8")).toBe(record);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const blob = sealBlob("assets/", png, keyring);
    expect(openBlob(blob.name, blob.sealed, keyring).equals(png)).toBe(true);
  });

  it("shows nothing of the plaintext, and seals the same bytes differently each time", () => {
    const a = seal(name, record, keyring);
    const b = seal(name, record, keyring);
    expect(a.equals(b)).toBe(false);
    expect(a.toString("latin1")).not.toContain("cpuMs");
  });

  it("refuses a changed byte in the header, the body or the tag", () => {
    const sealed = seal(name, record, keyring);
    // Byte 5 is the flags: turning on gzip is a flag this Dyno knows, so
    // only the header's binding into the tag refuses it. The nonce, the body
    // and the tag fail GCM's check.
    for (const at of [5, 12, 30, sealed.length - 1]) {
      const changed = Buffer.from(sealed);
      changed[at] = changed[at]! ^ 0x01;
      expect(() => open(name, changed, keyring), `byte ${at}`).toThrow(
        SealError,
      );
    }
  });

  it("refuses an object under another object's name", () => {
    const sealed = seal(name, record, keyring);
    const other = `runs/${DEVICE_A}/${RUN_B}.json.sealed`;
    expect(() => open(other, sealed, keyring)).toThrow(/another name/);
  });

  it("refuses a key version the keyring doesn't hold, or that the header was changed to", () => {
    const rotated = keyring.withNewVersion(counterRandom(500));
    expect(rotated.versions).toEqual([1, 2]);
    // Sealed under version 2; a keyring with only version 1 can't open it.
    const sealed = seal(name, record, rotated);
    expect(() => open(name, sealed, keyring)).toThrow(/key version 2/);
    // The header edited to say version 1, which the rotated keyring holds:
    // the header is bound into the tag, so it is refused.
    const relabeled = Buffer.from(sealed);
    relabeled.writeUInt32BE(1, 6);
    expect(() => open(name, relabeled, rotated)).toThrow(SealError);
    // An old object stays readable after the rotation.
    const old = seal(name, record, keyring);
    expect(open(name, old, rotated).toString("utf8")).toBe(record);
  });

  it("refuses a format it doesn't know, and bytes that aren't sealed", () => {
    const sealed = seal(name, record, keyring);
    const future = Buffer.from(sealed);
    future[4] = 9;
    expect(() => open(name, future, keyring)).toThrow(/format 9/);
    expect(() => open(name, Buffer.from(record), keyring)).toThrow(
      /not a sealed object/,
    );
  });

  it("checks a blob's HMAC after opening it", () => {
    const png = Buffer.from("png bytes, made up");
    const { name: blobName } = sealBlob("assets/", png, keyring);
    // Other bytes sealed under the blob's name open (the tag is right for
    // them) but aren't the blob: the HMAC refuses them.
    const planted = seal(blobName, Buffer.from("other bytes"), keyring);
    expect(() => openBlob(blobName, planted, keyring)).toThrow(
      /aren't the blob/,
    );
    expect(() =>
      openBlob("assets/not-a-hash.sealed", planted, keyring),
    ).toThrow(/isn't a blob's name/);
  });

  it("names a blob by a keyed hash: the same in one store, different under another key", () => {
    const png = Buffer.from("the same screenshot");
    expect(blobHash(png, keyring)).toBe(blobHash(png, keyring));
    expect(blobHash(png, keyring)).toMatch(/^[0-9a-f]{64}$/);
    const other = newKeyring(counterRandom(900));
    expect(blobHash(png, other)).not.toBe(blobHash(png, keyring));
  });
});

describe("the keyring", () => {
  it("is made once, mode 600 in a mode-700 folder in Dyno's state folder", () => {
    const made = ensureKeyring(env, counterRandom(3));
    const file = keyringFile(env);
    expect(file.startsWith(env.DYNO_STATE!)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(file, "..")).mode & 0o777).toBe(0o700);
    // A second call reads the same keyring; it never replaces the file.
    const before = readFileSync(file, "utf8");
    const again = ensureKeyring(env, counterRandom(77));
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(again.contentKey().equals(made.contentKey())).toBe(true);
    expect(readKeyring(env)!.namingKey().equals(made.namingKey())).toBe(true);
  });

  it("is never overwritten by a second first write; a new version replaces it whole", () => {
    const first = writeKeyring(newKeyring(counterRandom(21)), env);
    const second = writeKeyring(newKeyring(counterRandom(42)), env);
    expect(second.contentKey().equals(first.contentKey())).toBe(true);
    const rotated = writeKeyring(first.withNewVersion(counterRandom(63)), env, {
      replace: true,
    });
    expect(rotated.versions).toEqual([1, 2]);
    expect(rotated.contentKey(1).equals(first.contentKey())).toBe(true);
    expect(statSync(keyringFile(env)).mode & 0o777).toBe(0o600);
  });

  it("prints, logs and serializes as its versions only, never a key", () => {
    const keyring = newKeyring(counterRandom(5));
    const secrets = [keyring.contentKey(), keyring.namingKey()].flatMap((k) => [
      k.toString("base64"),
      k.toString("hex"),
    ]);
    const shown = [
      JSON.stringify(keyring),
      JSON.stringify({ keyring }),
      String(keyring),
      inspect(keyring),
      inspect({ nested: { keyring } }),
    ].join("\n");
    for (const s of secrets) {
      expect(shown).not.toContain(s);
    }
    expect(JSON.parse(JSON.stringify(keyring))).toEqual({
      current: 1,
      versions: [1],
    });
  });

  it("refuses a malformed keyring rather than making another", () => {
    mkdirSync(join(keyringFile(env), ".."), { recursive: true });
    writeFileSync(keyringFile(env), "{ not json");
    expect(() => ensureKeyring(env)).toThrow(/isn't readable/);
    expect(
      () =>
        new Keyring(
          new Map([
            [1, { content: Buffer.alloc(8), naming: Buffer.alloc(32) }],
          ]),
          1,
        ),
    ).toThrow(/32-byte/);
  });
});

describe("the store's place", () => {
  it("stays inside a results folder the user chose, and is ~/.cesium-bench/store for the default", () => {
    // BENCH_RESULTS set: the store is inside it, never beside it.
    expect(storeOf(results)).toBe(join(results, "store"));
    expect(storeRoot(env)).toBe(join(results, "store"));
    const chosen = join(dir, "bench-results");
    expect(storeOf(chosen).startsWith(`${chosen}/`)).toBe(true);
    // The default results folder keeps the design's layout.
    const home = homedir();
    expect(storeOf(join(home, ".cesium-bench", "results"))).toBe(
      join(home, ".cesium-bench", "store"),
    );
    expect(storeRoot({})).toBe(join(home, ".cesium-bench", "store"));
    // A run filed on an enrolled device lands inside the chosen folder.
    const target = runTarget({ results, device: { id: DEVICE_A }, id: RUN_A });
    expect(target.directory.startsWith(`${results}/`)).toBe(true);
    expect(target.assets.startsWith(`${results}/`)).toBe(true);
  });

  it("isn't read as a run by the legacy readers", () => {
    mkdirSync(join(store, "runs", DEVICE_A), { recursive: true });
    writeFileSync(join(store, "runs", DEVICE_A, `${RUN_A}.json`), "{}");
    expect([...unionFiles(results).keys()]).toEqual([`${RUN_A}.json`]);
  });
});

describe("the layout", () => {
  const keyring = () => newKeyring(counterRandom(7));

  it("files a run on an enrolled device under its ID, its assets as blobs", () => {
    const target = runTarget({ results, device: { id: DEVICE_A }, id: RUN_A });
    expect(target.directory).toBe(join(store, "runs", DEVICE_A));
    mkdirSync(join(target.assets, "strip"), { recursive: true });
    writeFileSync(join(target.assets, "a.png"), "one");
    writeFileSync(join(target.assets, "strip", "b.png"), "two");
    writeFileSync(join(target.assets, "c.png"), "one"); // the same bytes as a.png
    const blobs = settleAssets(target, keyring)!;
    expect(Object.keys(blobs).sort()).toEqual([
      "a.png",
      "c.png",
      "strip/b.png",
    ]);
    expect(blobs["a.png"]).toEqual({
      hash: blobHash(Buffer.from("one"), keyring()),
      bytes: 3,
      type: "image/png",
    });
    // Deduplicated: two names, one blob.
    expect(blobs["c.png"]!.hash).toBe(blobs["a.png"]!.hash);
    expect(readdirSync(join(store, "blobs"))).toHaveLength(2);
    expect(existsSync(target.assets)).toBe(false);
    // The record lists them; Dyno serves an asset from its blob.
    mkdirSync(target.directory, { recursive: true });
    const file = join(target.directory, `${RUN_A}.json`);
    writeFileSync(file, JSON.stringify({ id: RUN_A, blobs }));
    noteWritten(target, [file], blobs);
    const asset = findRunAsset(results, RUN_A, "a.png")!;
    expect(readFileSync(asset.path, "utf8")).toBe("one");
    expect(asset.type).toBe("image/png");
    expect(readOutbox(store)).toEqual([
      `runs/${DEVICE_A}/${RUN_A}.json`,
      `blobs/${blobs["a.png"]!.hash}`,
      `blobs/${blobs["strip/b.png"]!.hash}`,
    ]);
  });

  it("files a run on a machine that isn't enrolled in the legacy folder, as before", () => {
    const target = runTarget({
      results,
      device: { enrolled: false, alias: "laptop-a" },
      id: RUN_A,
    });
    expect(target).toEqual({
      store: undefined,
      directory: results,
      assets: join(results, RUN_A),
    });
    expect(settleAssets(target, keyring)).toBeUndefined();
    noteWritten(target, [join(results, `${RUN_A}.json`)]);
    expect(existsSync(store)).toBe(false);
  });

  it("reads the union of legacy files and every device's folder", () => {
    writeFileSync(join(results, `${RUN_OLD}.json`), "{}");
    writeFileSync(join(results, `${RUN_OLD}.summary.json`), "{}");
    mkdirSync(join(results, RUN_OLD));
    writeFileSync(join(results, RUN_OLD, "f.png"), "legacy png");
    for (const [device, run] of [
      [DEVICE_A, RUN_A],
      [DEVICE_B, RUN_B],
    ]) {
      mkdirSync(join(store, "runs", device!), { recursive: true });
      writeFileSync(join(store, "runs", device!, `${run}.json`), "{}");
    }
    // A folder that isn't a device's is ignored.
    mkdirSync(join(store, "runs", "not-a-device"), { recursive: true });
    writeFileSync(
      join(store, "runs", "not-a-device", "2026-11-22T10-00-00-000Z.json"),
      "{}",
    );
    expect([...unionFiles(results).keys()].sort()).toEqual([
      `${RUN_OLD}.json`,
      `${RUN_A}.json`,
      `${RUN_B}.json`,
    ]);
    expect(findRunFile(results, `${RUN_B}.json`)).toBe(
      join(store, "runs", DEVICE_B, `${RUN_B}.json`),
    );
    expect(findRunFile(results, `${RUN_OLD}.summary.json`)).toBe(
      join(results, `${RUN_OLD}.summary.json`),
    );
    expect(findRunAsset(results, RUN_OLD, "f.png")!.path).toBe(
      join(results, RUN_OLD, "f.png"),
    );
    // Nothing outside a run's files: no paths, no other names.
    expect(findRunFile(results, `../${RUN_OLD}.json`)).toBeUndefined();
    expect(findRunFile(results, "triage.json")).toBeUndefined();
    expect(findRunAsset(results, RUN_OLD, "../x.png")).toBeUndefined();
  });

  it("stores a blob once and refuses one whose bytes were changed", () => {
    const k = keyring();
    const hash = putBlob(store, Buffer.from("heatmap"), k);
    expect(putBlob(store, Buffer.from("heatmap"), k)).toBe(hash);
    expect(readBlob(store, hash, k)!.toString()).toBe("heatmap");
    writeFileSync(join(store, "blobs", hash), "planted");
    expect(() => readBlob(store, hash, k)).toThrow(/isn't the bytes/);
    expect(readBlob(store, "../outbox.jsonl")).toBeUndefined();
  });

  it("ingests nothing for a run that made no assets", () => {
    expect(
      ingestDirectory(store, join(store, "staging", RUN_A), keyring()),
    ).toEqual({});
  });
});

describe("judgments as events", () => {
  const at = (iso: string) => new Date(iso);

  it("fold two devices' triage of one alert to the newer, with its history", () => {
    writeEvent(store, DEVICE_A, {
      kind: "triage",
      subject: "alert-1",
      value: { status: "acknowledged", note: "looking" },
      at: at("2026-11-20T10:00:00Z"),
    });
    writeEvent(store, DEVICE_B, {
      kind: "triage",
      subject: "alert-1",
      value: { status: "fixed", note: "CS-900" },
      at: at("2026-11-21T10:00:00Z"),
    });
    writeEvent(store, DEVICE_A, {
      kind: "triage",
      subject: "alert-2",
      value: { status: "invalid" },
      at: at("2026-11-19T10:00:00Z"),
    });
    const state = triageState(results);
    expect(state.get("alert-1")).toMatchObject({
      value: { status: "fixed", note: "CS-900" },
      device: DEVICE_B,
      history: [
        {
          value: { status: "acknowledged", note: "looking" },
          device: DEVICE_A,
          at: "2026-11-20T10:00:00.000Z",
        },
      ],
    });
    expect(readTriage(results)).toEqual({
      "alert-1": { status: "fixed", note: "CS-900" },
      "alert-2": { status: "invalid" },
    });
  });

  it("fold in the order the events were made, whichever device wrote later", () => {
    // Device B's older judgment, written after A's newer one, doesn't win.
    writeEvent(store, DEVICE_A, {
      kind: "triage",
      subject: "alert-1",
      value: { status: "fixed" },
      at: at("2026-11-22T10:00:00Z"),
    });
    writeEvent(store, DEVICE_B, {
      kind: "triage",
      subject: "alert-1",
      value: { status: "new" },
      at: at("2026-11-21T10:00:00Z"),
    });
    expect(readTriage(results)["alert-1"]).toEqual({ status: "fixed" });
    // A tie in time falls to the device ID, the same on every device.
    const tie: StoreEvent[] = [
      {
        kind: "pin" as const,
        subject: "r",
        value: 1,
        at: "2026-11-22T10:00:00.000Z",
        device: DEVICE_B,
        file: "x",
      },
      {
        kind: "pin" as const,
        subject: "r",
        value: 2,
        at: "2026-11-22T10:00:00.000Z",
        device: DEVICE_A,
        file: "y",
      },
    ];
    expect(foldEvents(tie).get("pin\u0000r")!.value).toBe(1);
    expect(foldEvents([...tie].reverse()).get("pin\u0000r")!.value).toBe(1);
  });

  it("read the legacy triage file as the oldest entries", () => {
    writeFileSync(
      join(results, "triage.json"),
      JSON.stringify({
        "alert-1": { status: "acknowledged", updated: "2026-11-01T00:00:00Z" },
        "alert-3": { status: "invalid" },
      }),
    );
    writeEvent(store, DEVICE_A, {
      kind: "triage",
      subject: "alert-1",
      value: { status: "fixed" },
      at: at("2026-11-20T10:00:00Z"),
    });
    expect(readTriage(results)).toEqual({
      "alert-1": { status: "fixed" },
      "alert-3": { status: "invalid" },
    });
    expect(triageState(results).get("alert-1")!.history).toEqual([
      {
        value: { status: "acknowledged", updated: "2026-11-01T00:00:00Z" },
        at: "2026-11-01T00:00:00.000Z",
        device: null,
      },
    ]);
  });

  it("skip an event filed under another device's folder", () => {
    const e = writeEvent(store, DEVICE_A, {
      kind: "pin",
      subject: RUN_A,
      value: { pinned: "2026-11-20T10:00:00.000Z" },
    });
    // Device B's folder holding an event that says it is A's.
    mkdirSync(join(store, "events", DEVICE_B), { recursive: true });
    writeFileSync(
      join(store, "events", DEVICE_B, e.file),
      readFileSync(join(store, "events", DEVICE_A, e.file)),
    );
    expect(readEvents(store, "pin").map((x) => x.device)).toEqual([DEVICE_A]);
    expect(() =>
      writeEvent(store, "../escape", {
        kind: "pin",
        subject: "x",
        value: null,
      }),
    ).toThrow(/device ID/);
    expect(() =>
      writeEvent(store, DEVICE_A, {
        kind: "script" as "pin",
        subject: "x",
        value: null,
      }),
    ).toThrow(/event kind/);
  });

  it("are written as events only on an enrolled machine; elsewhere the caller keeps the legacy file", () => {
    const on = (day: string) => `2026-11-${day}T10:00:00.000Z`;
    expect(
      saveTriage(
        results,
        { "alert-1": { status: "fixed", updated: on("20") } },
        env,
      ),
    ).toBeUndefined();
    expect(existsSync(store)).toBe(false);
    enroll(DEVICE_A);
    const written = saveTriage(
      results,
      {
        "alert-1": { status: "fixed", updated: on("20") },
        "alert-2": { status: "new", updated: on("20") },
      },
      env,
      at(on("20")),
    )!;
    expect(written.map((e: Json) => e.subject).sort()).toEqual([
      "alert-1",
      "alert-2",
    ]);
    // Saving the same entries again writes nothing; one change writes one.
    expect(saveTriage(results, readTriage(results), env)).toEqual([]);
    expect(
      saveTriage(
        results,
        { "alert-2": { status: "invalid", updated: on("21") } },
        env,
        at(on("21")),
      )!.map((e: Json) => e.subject),
    ).toEqual(["alert-2"]);
    expect(readOutbox(storeOf(results))).toHaveLength(3);
    // The legacy file was never written.
    expect(existsSync(join(results, "triage.json"))).toBe(false);
  });

  it("never let a stale view undo newer triage from another device", () => {
    enroll(DEVICE_A);
    // Tab A loaded when alert-Y was new. Then device B triaged Y.
    writeEvent(store, DEVICE_B, {
      kind: "triage",
      subject: "alert-Y",
      value: {
        status: "fixed",
        note: "CS-900",
        updated: "2026-11-22T10:00:00.000Z",
      },
      at: at("2026-11-22T10:00:00Z"),
    });
    // Tab A triages X. Today's view posts only X; an older view posts its
    // whole object, with its stale copy of Y, or without Y at all.
    const x = { status: "acknowledged", updated: "2026-11-23T10:00:00.000Z" };
    const posts = [
      { changes: { "alert-X": x } },
      {
        "alert-X": x,
        "alert-Y": { status: "new", updated: "2026-11-01T10:00:00.000Z" },
      },
      { "alert-X": x },
    ];
    for (const post of posts) {
      saveTriage(
        results,
        triagePostPatch(post) as Json,
        env,
        at("2026-11-23T10:00:00Z"),
      );
      expect(readTriage(results)["alert-Y"]).toEqual({
        status: "fixed",
        note: "CS-900",
        updated: "2026-11-22T10:00:00.000Z",
      });
      expect(readTriage(results)["alert-X"]).toEqual(x);
    }
    // X was written once; Y never.
    expect(
      readEvents(store, "triage")
        .map((e) => e.subject)
        .sort(),
    ).toEqual(["alert-X", "alert-Y"]);
  });

  it("keep newer legacy triage when a machine that isn't enrolled saves from a stale view", () => {
    writeFileSync(
      join(results, "triage.json"),
      JSON.stringify({
        "alert-Y": { status: "fixed", updated: "2026-11-22T10:00:00.000Z" },
      }),
    );
    const after = legacyTriageAfter(results, {
      "alert-X": {
        status: "acknowledged",
        updated: "2026-11-23T10:00:00.000Z",
      },
      "alert-Y": { status: "new", updated: "2026-11-01T10:00:00.000Z" },
    });
    expect(after).toEqual({
      "alert-Y": { status: "fixed", updated: "2026-11-22T10:00:00.000Z" },
      "alert-X": {
        status: "acknowledged",
        updated: "2026-11-23T10:00:00.000Z",
      },
    });
  });

  it("fold pins over the legacy pins, an unpin clearing one", () => {
    enroll(DEVICE_A);
    const legacy = new Map([[RUN_OLD, "2026-11-02T00:00:00.000Z"]]);
    savePin(
      results,
      RUN_A,
      "2026-11-20T10:00:00.000Z",
      env,
      at("2026-11-20T10:00:00Z"),
    );
    savePin(results, RUN_OLD, undefined, env, at("2026-11-21T10:00:00Z"));
    expect([...foldPins(results, legacy)]).toEqual([
      [RUN_A, "2026-11-20T10:00:00.000Z"],
    ]);
  });

  it("fold pins by time: an older unpin event doesn't clear a newer pins.json pin", () => {
    enroll(DEVICE_A);
    // Unpinned by an event on the 10th; pinned again on the 25th by an
    // older Dyno, which writes only pins.json.
    savePin(results, RUN_OLD, undefined, env, at("2026-11-10T10:00:00Z"));
    const legacy = new Map([[RUN_OLD, "2026-11-25T00:00:00.000Z"]]);
    expect([...foldPins(results, legacy)]).toEqual([
      [RUN_OLD, "2026-11-25T00:00:00.000Z"],
    ]);
  });

  it("apply image reviews to a run's checks without changing its file", () => {
    enroll(DEVICE_A);
    const record = {
      checks: [
        { key: "k1", status: "changed" },
        {
          key: "k2",
          status: "new",
          review: { decision: "reject", note: "old" },
        },
      ],
    };
    saveReview(
      results,
      {
        run: `${RUN_A}.json`,
        key: "k1",
        review: {
          decision: "approve",
          note: "",
          by: "dyno",
          at: "2026-11-20T10:00:00.000Z",
        },
      },
      env,
    );
    const shown = withReviews(record, `${RUN_A}.json`, reviewState(results));
    expect(shown.checks[0]).toMatchObject({
      approved: true,
      review: { decision: "approve" },
    });
    expect(shown.checks[1]).toEqual(record.checks[1]);
    expect(record.checks[0]).toEqual({ key: "k1", status: "changed" });
  });

  it("add annotations beside the legacy file's", () => {
    writeFileSync(
      join(results, "annotations.json"),
      JSON.stringify({
        annotations: [
          { date: "2026-11-01T00:00:00.000Z", kind: "machine", text: "old" },
        ],
      }),
    );
    enroll(DEVICE_A);
    saveAnnotation(
      results,
      { date: "2026-11-20T00:00:00.000Z", kind: "note", text: "new" },
      env,
    );
    expect(readAnnotations(results).map((n: Json) => n.text)).toEqual([
      "old",
      "new",
    ]);
  });
});

describe("Dyno over the union", () => {
  const summaryOf = (id: string, date: string) => ({
    id,
    date,
    purpose: "dev",
    commit: "aaaaaaaaaaaa",
    branch: "main",
    tags: [],
    validity: { valid: 1, warning: 0, invalid: 0 },
    scenes: [],
  });

  /** A legacy run and one in device A's store folder, both made up. */
  function twoRuns() {
    writeFileSync(
      join(results, `${RUN_OLD}.summary.json`),
      JSON.stringify(summaryOf(RUN_OLD, "2026-11-01T10:00:00.000Z")),
    );
    const folder = join(store, "runs", DEVICE_A);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, `${RUN_A}.summary.json`),
      JSON.stringify(summaryOf(RUN_A, "2026-11-20T10:00:00.000Z")),
    );
    writeFileSync(join(folder, `${RUN_A}.json`), JSON.stringify({ id: RUN_A }));
  }

  async function dyno(...argv: string[]) {
    const { dispatch } = await import("../bench/suite/commands/dispatch.mjs");
    const { TABLE } = await import("../bench/suite/commands/table.mjs");
    const out: string[] = [];
    const code = await dispatch([...argv, "--json"], {
      table: TABLE,
      env,
      stdout: (line: string) => out.push(line),
      stderr: () => {},
    });
    return {
      code,
      body: JSON.parse(out.join("\n")) as Json,
      text: out.join("\n"),
    };
  }

  it("lists and shows legacy runs and the store's together", async () => {
    twoRuns();
    const listed = await dyno("runs");
    expect(listed.body.runs.map((r: Json) => r.id)).toEqual([RUN_A, RUN_OLD]);
    const shown = await dyno("result", "show", RUN_A);
    expect(shown.code).toBe(0);
    expect(shown.body.report).toBe(
      join(store, "runs", DEVICE_A, `${RUN_A}.html`),
    );
  });

  it("pins as an event on an enrolled device, and as before elsewhere", async () => {
    twoRuns();
    const { pinnedRuns } = await import("../bench/suite/commands/runs.mjs");
    // Not enrolled: pins.json, as before.
    expect((await dyno("pin", RUN_OLD)).body.pinned).toBe(true);
    expect(existsSync(join(results, "pins.json"))).toBe(true);
    // Enrolled: an event; pins.json isn't rewritten.
    enroll(DEVICE_A);
    const before = readFileSync(join(results, "pins.json"), "utf8");
    expect((await dyno("pin", RUN_A)).body.changed).toBe(true);
    expect((await dyno("pin", RUN_OLD, "--unpin")).body.pinned).toBe(false);
    expect(readFileSync(join(results, "pins.json"), "utf8")).toBe(before);
    expect(readEvents(store, "pin").map((e) => e.subject)).toEqual([
      RUN_A,
      RUN_OLD,
    ]);
    expect([...pinnedRuns(results)]).toEqual([RUN_A]);
  });

  it("storage status: the store by device, the outbox, the keyring's versions and no remote, never a key", async () => {
    twoRuns();
    enroll(DEVICE_A);
    const keyring = ensureKeyring(env, counterRandom(11));
    saveTriage(results, { "alert-1": { status: "fixed" } }, env);
    const { code, body, text } = await dyno("storage", "status");
    expect(code).toBe(0);
    expect(body.results_store).toMatchObject({
      device: DEVICE_A,
      devices: [{ id: DEVICE_A, here: true, runs: 1, imageRuns: 0, events: 1 }],
      outbox: 1,
      keyring: { versions: [1], current: 1 },
      remote: null,
    });
    for (const k of [keyring.contentKey(), keyring.namingKey()]) {
      expect(text).not.toContain(k.toString("base64"));
      expect(text).not.toContain(k.toString("hex"));
    }
    // --fake gives the same shape, made up.
    const fake = await dyno("storage", "status", "--fake");
    const shape = (o: Json) => Object.keys(o).sort();
    expect(shape(fake.body.results_store)).toEqual(shape(body.results_store));
    expect(shape(fake.body.results_store.devices[0])).toEqual(
      shape(body.results_store.devices[0]),
    );
    // The datasets row counts the datasets' own folder, not the store.
    expect(body.stores.find((r: Json) => r.name === "datasets").path).toMatch(
      /datasets$/,
    );
  });
});

describe("the dev server's view", () => {
  /** Runs the middleware on one GET; the status, type and body, or "next". */
  async function get(url: string) {
    const { storeMiddleware } =
      await import("../bench/suite/storage/serve.mjs");
    const handler = storeMiddleware("/bench-results", results);
    return new Promise<Json | "next">((resolve) => {
      const chunks: Buffer[] = [];
      const headers: Record<string, string> = {};
      const res = {
        statusCode: 200,
        setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v),
        write: (c: Buffer) => chunks.push(Buffer.from(c)),
        on: () => res,
        once: () => res,
        emit: () => true,
        end(c?: Buffer | string) {
          if (c) {
            chunks.push(Buffer.from(c));
          }
          resolve({
            status: res.statusCode,
            type: headers["content-type"],
            body: Buffer.concat(chunks).toString(),
          });
        },
      };
      handler({ method: "GET", url } as never, res as never, () =>
        resolve("next"),
      );
    });
  }

  it("serves a store run's record and its asset from a blob; legacy files fall through", async () => {
    const target = runTarget({ results, device: { id: DEVICE_A }, id: RUN_A });
    mkdirSync(target.assets, { recursive: true });
    writeFileSync(join(target.assets, "strip.png"), "made-up png");
    const blobs = settleAssets(target, () => newKeyring(counterRandom(13)))!;
    mkdirSync(target.directory, { recursive: true });
    writeFileSync(
      join(target.directory, `${RUN_A}.json`),
      JSON.stringify({ id: RUN_A, blobs }),
    );
    const asset = (await get(`/bench-results/${RUN_A}/strip.png`)) as Json;
    expect(asset.body).toBe("made-up png");
    expect(asset.type).toBe("image/png");
    expect(
      ((await get(`/bench-results/${RUN_A}.json`)) as Json).body,
    ).toContain(RUN_A);
    writeFileSync(join(results, `${RUN_OLD}.json`), "{}");
    // The legacy run is found too (the union); an unknown file falls through.
    expect(((await get(`/bench-results/${RUN_OLD}.json`)) as Json).body).toBe(
      "{}",
    );
    expect(await get(`/bench-results/${RUN_A}/other.png`)).toBe("next");
    expect(await get("/bench-results/studies/index.json")).toBe("next");
    expect(await get(`/bench-results/%2e%2e/${RUN_A}.json`)).toBe("next");
  });

  it("serves an image run with every device's reviews applied, and the annotations", async () => {
    mkdirSync(join(results, "images"), { recursive: true });
    writeFileSync(
      join(results, "images", `${RUN_OLD}.json`),
      JSON.stringify({ checks: [{ key: "k1", status: "changed" }] }),
    );
    writeEvent(store, DEVICE_B, {
      kind: "approval",
      subject: `${RUN_OLD}.json#k1`,
      value: {
        decision: "approve",
        note: "",
        by: "dyno",
        at: "2026-11-21T00:00:00.000Z",
      },
    });
    const run = JSON.parse(
      ((await get(`/bench-results/images/${RUN_OLD}.json`)) as Json).body,
    );
    expect(run.checks[0]).toMatchObject({
      approved: true,
      review: { decision: "approve" },
    });
    writeEvent(store, DEVICE_A, {
      kind: "annotation",
      subject: "n1",
      value: {
        date: "2026-11-20T00:00:00.000Z",
        kind: "note",
        text: "made up",
      },
    });
    const notes = JSON.parse(
      ((await get("/bench-results/annotations.json")) as Json).body,
    );
    expect(notes.annotations.map((n: Json) => n.text)).toEqual(["made up"]);
  });
});

describe("crashes and links", () => {
  const keyring = () => newKeyring(counterRandom(31));

  it("skip a torn outbox line, a torn event and a leftover temporary file", () => {
    writeEvent(store, DEVICE_A, {
      kind: "pin",
      subject: RUN_A,
      value: { pinned: "2026-11-20T10:00:00.000Z" },
      at: new Date("2026-11-20T10:00:00Z"),
    });
    const events = join(store, "events", DEVICE_A);
    // A crash mid-write: a torn event under its real name, and a temporary
    // file left beside it.
    writeFileSync(
      join(events, "2026-11-21T10-00-00-000Z-pin-aaaaaaaaaaaa.json"),
      '{"format":1,"kind":"pin","sub',
    );
    writeFileSync(
      join(
        events,
        "2026-11-22T10-00-00-000Z-pin-bbbbbbbbbbbb.json.0123456789ab.tmp",
      ),
      JSON.stringify({
        format: 1,
        kind: "pin",
        subject: RUN_B,
        at: "2026-11-22T10:00:00.000Z",
        device: DEVICE_A,
        value: null,
      }),
    );
    expect(readEvents(store, "pin").map((e) => e.subject)).toEqual([RUN_A]);
    // The outbox: a torn last line is skipped, the whole ones kept.
    const before = readOutbox(store);
    expect(before).toHaveLength(1);
    writeFileSync(
      join(store, "outbox.jsonl"),
      `${readFileSync(join(store, "outbox.jsonl"), "utf8")}{"name":"blobs/ab`,
    );
    expect(readOutbox(store)).toEqual(before);
  });

  it("write an event's outbox line before the event, and leave no temporary file", () => {
    const e = writeEvent(store, DEVICE_A, {
      kind: "pin",
      subject: RUN_A,
      value: null,
    });
    expect(readOutbox(store)).toEqual([`events/${DEVICE_A}/${e.file}`]);
    expect(readdirSync(join(store, "events", DEVICE_A))).toEqual([e.file]);
  });

  it("replace a torn blob instead of keeping it", () => {
    const k = keyring();
    const bytes = Buffer.from("a whole heatmap, made up");
    const hash = blobHash(bytes, k);
    mkdirSync(join(store, "blobs"), { recursive: true });
    writeFileSync(join(store, "blobs", hash), bytes.subarray(0, 5)); // torn
    expect(putBlob(store, bytes, k)).toBe(hash);
    expect(readBlob(store, hash, k)!.equals(bytes)).toBe(true);
    expect(readdirSync(join(store, "blobs"))).toEqual([hash]);
  });

  it("ingest no symlink: a loop doesn't recurse, and nothing outside becomes a blob", () => {
    const staging = join(store, "staging", RUN_A);
    mkdirSync(join(staging, "sub"), { recursive: true });
    writeFileSync(join(staging, "a.png"), "inside");
    writeFileSync(join(dir, "outside.txt"), "outside");
    symlinkSync(staging, join(staging, "sub", "loop"));
    symlinkSync(join(dir, "outside.txt"), join(staging, "leak.txt"));
    writeFileSync(join(staging, "half.png.0123456789ab.tmp"), "torn");
    expect(Object.keys(ingestDirectory(store, staging, keyring()))).toEqual([
      "a.png",
    ]);
  });

  it("refuse a run file or asset that a symlink leads out of its folder", () => {
    writeFileSync(join(dir, "secret.png"), "outside the results");
    mkdirSync(join(results, RUN_OLD));
    symlinkSync(join(dir, "secret.png"), join(results, RUN_OLD, "shot.png"));
    expect(findRunAsset(results, RUN_OLD, "shot.png")).toBeUndefined();
    writeFileSync(join(dir, "elsewhere.json"), "{}");
    symlinkSync(join(dir, "elsewhere.json"), join(results, `${RUN_OLD}.json`));
    expect(findRunFile(results, `${RUN_OLD}.json`)).toBeUndefined();
    // A link that stays inside is fine; a name that leaves is refused.
    writeFileSync(join(results, RUN_OLD, "real.png"), "inside");
    symlinkSync(
      join(results, RUN_OLD, "real.png"),
      join(results, RUN_OLD, "alias.png"),
    );
    expect(findRunAsset(results, RUN_OLD, "alias.png")?.path).toBe(
      join(results, RUN_OLD, "alias.png"),
    );
    expect(inside(results, "../x")).toBeUndefined();
    expect(inside(results, "..")).toBeUndefined();
  });

  it("serve an asset with the media type of its name, never the record's", async () => {
    const target = runTarget({ results, device: { id: DEVICE_A }, id: RUN_A });
    mkdirSync(target.assets, { recursive: true });
    writeFileSync(join(target.assets, "shot.png"), "<script>made up</script>");
    writeFileSync(join(target.assets, "page.html"), "<script>made up</script>");
    const blobs = settleAssets(target, keyring)!;
    // A record from another device declares text/html for both.
    for (const b of Object.values(blobs)) {
      (b as Json).type = "text/html";
    }
    mkdirSync(target.directory, { recursive: true });
    writeFileSync(
      join(target.directory, `${RUN_A}.json`),
      JSON.stringify({ id: RUN_A, blobs }),
    );
    expect(findRunAsset(results, RUN_A, "shot.png")!.type).toBe("image/png");
    expect(findRunAsset(results, RUN_A, "page.html")!.type).toBe(
      "application/octet-stream",
    );
    const { storeMiddleware } =
      await import("../bench/suite/storage/serve.mjs");
    const headers: Record<string, string> = {};
    await new Promise<void>((done) => {
      const res = {
        statusCode: 200,
        setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v),
        write: () => true,
        on: () => res,
        once: () => res,
        emit: () => true,
        end: () => done(),
      };
      storeMiddleware("/bench-results", results)(
        { method: "GET", url: `/bench-results/${RUN_A}/page.html` } as never,
        res as never,
        () => done(),
      );
    });
    expect(headers["content-type"]).toBe("application/octet-stream");
    expect(headers["x-content-type-options"]).toBe("nosniff");
  });
});

describe("the merge round's checks", () => {
  /** What the results folder's static handler answers for `url`: 404, 200 with the body, or fell through. */
  async function ask(exclude: (path: string) => boolean, url: string) {
    const handler = directoryMiddleware(results, { exclude });
    return new Promise<{ status: number | "next"; body: string }>((done) => {
      const chunks: Buffer[] = [];
      const res = Object.assign(
        new Writable({
          write(chunk, _encoding, cb) {
            chunks.push(Buffer.from(chunk));
            cb();
          },
          final(cb) {
            cb();
            done({
              status: res.statusCode,
              body: Buffer.concat(chunks).toString(),
            });
          },
        }),
        { statusCode: 200, setHeader: () => res },
      );
      handler({ url } as never, res as never, () =>
        done({ status: "next", body: "" }),
      );
    });
  }

  it("never serves the store through the static handler, whatever the case of its folder names (CS-1571)", async () => {
    const hash = "a".repeat(64);
    mkdirSync(join(store, "blobs"), { recursive: true });
    writeFileSync(join(store, "blobs", hash), "sealed bytes");
    writeFileSync(join(results, `${RUN_OLD}.json`), '{"legacy":true}');
    // The handler with the exclusion a case-insensitive host (macOS, Windows) gets.
    const folded = storeExclusion(results, "darwin");
    for (const url of [
      `/store/blobs/${hash}`,
      `/Store/Blobs/${hash}`,
      `/STORE/BLOBS/${hash}`,
      `/%53tore/blobs/${hash}`,
      "/store/outbox.jsonl",
      "/sToRe/outbox.jsonl",
    ]) {
      expect(await ask(folded, url), url).toEqual({ status: 404, body: "" });
    }
    // A legacy file, and a sibling that only starts with the store's name, are served.
    expect(await ask(folded, `/${RUN_OLD}.json`)).toEqual({
      status: 200,
      body: '{"legacy":true}',
    });
    writeFileSync(join(results, "store-notes.txt"), "notes");
    expect(await ask(folded, "/store-notes.txt")).toEqual({
      status: 200,
      body: "notes",
    });
    // Where paths are case-sensitive, the exact name is refused all the same.
    expect(
      await ask(storeExclusion(results, "linux"), `/store/blobs/${hash}`),
    ).toEqual({ status: 404, body: "" });
  });

  it("checks the file's real path: Unicode case folding and symlinks can't reach the store (CS-1571)", async () => {
    const hash = "a".repeat(64);
    mkdirSync(join(store, "blobs"), { recursive: true });
    writeFileSync(join(store, "blobs", hash), "sealed bytes");
    writeFileSync(join(store, "outbox.jsonl"), "sealed bytes");
    symlinkSync(store, join(results, "link"));
    const exclude = storeExclusion(results, "darwin");
    // U+017F, U+FB06 and U+FB05 open `store/` on APFS; where they don't, the
    // path doesn't exist and falls through to next. Neither may serve it.
    for (const url of [
      `/%C5%BFtore/blobs/${hash}`,
      `/%EF%AC%86ore/blobs/${hash}`,
      `/%EF%AC%85ore/blobs/${hash}`,
      "/%C5%BFtore/outbox.jsonl",
      `/link/blobs/${hash}`,
      "/link/outbox.jsonl",
    ]) {
      const got = await ask(exclude, url);
      expect(got.body, url).not.toBe("sealed bytes");
      expect(got.status, url).not.toBe(200);
    }
  });

  it("keeps the store out of the results folder's static handler and its size", async () => {
    const isStore = storeExclusion(results);
    expect(isStore(join(store, "events", DEVICE_A, "x.json"))).toBe(true);
    expect(isStore(join(store, "outbox.jsonl"))).toBe(true);
    expect(isStore(store)).toBe(true);
    // Case-folded on macOS and Windows, exact elsewhere (CS-1571).
    const upper = join(results, "STORE", "Blobs", "x");
    expect(storeExclusion(results, "darwin")(upper)).toBe(true);
    expect(storeExclusion(results, "win32")(upper)).toBe(true);
    expect(storeExclusion(results, "linux")(upper)).toBe(false);
    expect(isStore(join(results, `${RUN_OLD}.json`))).toBe(false);
    expect(isStore(join(results, "store-notes.txt"))).toBe(false);
    // The default results folder's store is beside it: nothing inside is excluded.
    const home = join(homedir(), ".cesium-bench", "results");
    expect(storeExclusion(home)(join(home, "store", "x"))).toBe(false);
    // storage status: the results row counts the legacy files, not the store's.
    writeFileSync(join(results, `${RUN_OLD}.json`), "{}");
    mkdirSync(join(store, "blobs"), { recursive: true });
    writeFileSync(join(store, "blobs", "a".repeat(64)), "x".repeat(1000));
    const { storageStatus } =
      await import("../bench/suite/commands/status.mjs");
    const row = (await storageStatus({ env })).stores.find(
      (s: Json) => s.name === "results",
    )!;
    expect(row).toMatchObject({ files: 1, bytes: 2 });
  });

  it("answers a stale triage post with the IDs it skipped, not a silent success", () => {
    enroll(DEVICE_A);
    writeEvent(store, DEVICE_B, {
      kind: "triage",
      subject: "alert-Y",
      value: { status: "fixed", updated: "2026-11-22T10:00:00.000Z" },
      at: new Date("2026-11-22T10:00:00Z"),
    });
    const stale = { status: "new", updated: "2026-11-01T10:00:00.000Z" };
    const x = { status: "acknowledged", updated: "2026-11-23T10:00:00.000Z" };
    expect(
      postTriage(results, { changes: { "alert-X": x, "alert-Y": stale } }, env),
    ).toEqual({ status: 200, body: { skipped: ["alert-Y"] } });
    expect(readTriage(results)["alert-X"]).toEqual(x);
    expect(readTriage(results)["alert-Y"]!.status).toBe("fixed");
    // All applied, or already there: 204 and no body.
    expect(postTriage(results, { changes: { "alert-X": x } }, env)).toEqual({
      status: 204,
      body: undefined,
    });
    expect(planTriage(results, { "alert-Y": stale }).skipped).toEqual([
      "alert-Y",
    ]);
  });

  it("answers the same way on a machine that isn't enrolled, writing the legacy file", () => {
    writeFileSync(
      join(results, "triage.json"),
      JSON.stringify({
        "alert-Y": { status: "fixed", updated: "2026-11-22T10:00:00.000Z" },
      }),
    );
    const reply = postTriage(
      results,
      {
        changes: {
          "alert-X": {
            status: "acknowledged",
            updated: "2026-11-23T10:00:00.000Z",
          },
          "alert-Y": { status: "new", updated: "2026-11-01T10:00:00.000Z" },
        },
      },
      env,
    );
    expect(reply).toEqual({ status: 200, body: { skipped: ["alert-Y"] } });
    const file = JSON.parse(readFileSync(join(results, "triage.json"), "utf8"));
    expect(file["alert-Y"].status).toBe("fixed");
    expect(file["alert-X"].status).toBe("acknowledged");
    expect(existsSync(store)).toBe(false);
  });

  it("serves a legacy run folder that is a symlink resolving inside the results folder", () => {
    mkdirSync(join(results, "archive", RUN_OLD), { recursive: true });
    writeFileSync(join(results, "archive", RUN_OLD, "shot.png"), "inside");
    symlinkSync(join(results, "archive", RUN_OLD), join(results, RUN_OLD));
    expect(findRunAsset(results, RUN_OLD, "shot.png")?.path).toBe(
      join(results, RUN_OLD, "shot.png"),
    );
  });
});
