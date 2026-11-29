// The results store's part of `dyno storage status` (CS-734): its runs,
// events and blobs, the outbox, the keyring's versions (never a key) and the
// remote, which nothing configures yet (CS-735 adds sync). Paths are shown
// with the home folder as ~ (displayPath); nothing here prints a key.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { displayPath } from "../devices.mjs";
import { readKeyring } from "../storage/keyring.mjs";
import { readOutbox } from "../storage/outbox.mjs";
import {
  blobsDirectory,
  deviceEventsDirectory,
  deviceRunsDirectory,
  resultsDirectory,
  storeDevices,
  storeOf,
} from "../storage/paths.mjs";
import { thisDevice } from "../storage/judgments.mjs";

const count = (directory, pick) =>
  existsSync(directory) ? readdirSync(directory).filter(pick).length : 0;

const isRecord = (n) => n.endsWith(".json") && !n.endsWith(".summary.json");

/** What the store holds, by device; and its outbox, keyring and remote. */
export function storeStatus({ env = process.env } = {}) {
  const results = resultsDirectory(env);
  const store = storeOf(results);
  const devices = [
    ...new Set([...storeDevices(store, "runs"), ...storeDevices(store, "events")]),
  ].sort();
  const blobs = blobsDirectory(store);
  let blobBytes = 0;
  let blobCount = 0;
  if (existsSync(blobs)) {
    for (const name of readdirSync(blobs)) {
      if (/^[0-9a-f]{64}$/.test(name)) {
        blobCount++;
        blobBytes += statSync(join(blobs, name)).size;
      }
    }
  }
  let keyring;
  let keyringProblem;
  try {
    keyring = readKeyring(env);
  } catch (error) {
    keyringProblem = error.message;
  }
  const here = thisDevice(env);
  return {
    path: displayPath(store, env),
    device: here ?? null,
    devices: devices.map((id) => ({
      id,
      here: id === here,
      runs: count(deviceRunsDirectory(store, id), isRecord),
      imageRuns: count(deviceRunsDirectory(store, id, true), isRecord),
      events: count(deviceEventsDirectory(store, id), (n) => n.endsWith(".json")),
    })),
    blobs: { count: blobCount, bytes: blobBytes },
    outbox: readOutbox(store).length,
    keyring: keyring
      ? { versions: keyring.versions, current: keyring.current }
      : keyringProblem
        ? { problem: keyringProblem }
        : null,
    remote: null,
  };
}

/** The same shape, made up, for `--fake`. */
export const fakeStoreStatus = () => ({
  path: "/fake/store",
  device: "aaaaaaaaaaaaaaaaaaaaaaaaaa",
  devices: [
    {
      id: "aaaaaaaaaaaaaaaaaaaaaaaaaa",
      here: true,
      runs: 2,
      imageRuns: 1,
      events: 3,
    },
  ],
  blobs: { count: 4, bytes: 4000 },
  outbox: 6,
  keyring: { versions: [1], current: 1 },
  remote: null,
});

/** The lines `dyno storage status` adds for the results store. */
export function storeLines(s, bytesLabel) {
  return [
    "",
    `results store  ${s.path}`,
    s.device
      ? "  new runs and judgments go here, filed under this device"
      : "  this machine isn't enrolled (dyno device enroll): new runs go to the results folder, as before",
    ...s.devices.map(
      (d) =>
        `  ${d.here ? "*" : " "} ${d.id}  ${d.runs} runs, ${d.imageRuns} image runs, ${d.events} events`,
    ),
    `  blobs: ${s.blobs.count} (${bytesLabel(s.blobs.bytes)})`,
    `  keyring: ${
      s.keyring?.versions
        ? `key versions ${s.keyring.versions.join(", ")} (current ${s.keyring.current})`
        : s.keyring?.problem
          ? s.keyring.problem
          : "none yet (made at the first run with screenshots)"
    }`,
    `  remote: none configured; ${s.outbox} object${s.outbox === 1 ? "" : "s"} written here wait in the outbox`,
    "  worktrees on a base from before CS-734 read only the results folder: they don't see these runs or judgments",
  ];
}
