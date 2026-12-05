// The handbook's content that is read, not written (CS-1027): the state of each
// project, the runs pinned in Dyno's results store, and the header of each tab
// (its status, its "checked" date and a warning when its files have changed
// since). It is a plain module: no build, no bundler, no browser. Each function
// takes the paths it reads and returns data, so the static page's generator
// (scripts/handbookData.mjs) and Dyno's Docs page (CS-1145) both call it.
//
//   readProjects(root)        work/projects and work/items, counted by state
//   readPinnedRuns({ env })   runs pinned in Dyno's results store (`dyno pin`),
//                             with their verdict in words and none of their
//                             measured values
//   readTabHeaders(root)      TAB_HEADERS, with drift against git
//   readHandbookContent(...)  the three together
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPins } from "../bench/suite/commands/runs.mjs";
import { findRunFile } from "../bench/suite/storage/runs.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The front matter of a work file: scalars and `[a, b]` lists, nothing else. */
export function frontMatter(text) {
  // Either line ending: git for Windows checks text out with CRLF.
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) {
    return {};
  }
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (!kv) {
      continue;
    }
    let value = kv[2].trim();
    if (value.startsWith("[") && value.endsWith("]")) {
      out[kv[1]] = value
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) {
      value = value.slice(1, -1);
    }
    out[kv[1]] = value;
  }
  return out;
}

function readFiles(dir) {
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => frontMatter(readFileSync(join(dir, f), "utf8")))
    : [];
}

/**
 * The words for a project's items. Dropped items don't count. `done` is the
 * number built, `total` the number that are not dropped.
 */
export function stateWords({ done, inProgress, total }) {
  if (total === 0) {
    return "No work items yet";
  }
  if (done === total) {
    return "Built";
  }
  if (done === 0) {
    return inProgress > 0 ? "In progress; nothing finished yet" : "Planned";
  }
  return done * 2 >= total ? "Mostly built" : "First slices built";
}

/**
 * Every project of work/: its title, its items counted by state, and its state
 * in words, from the items and not from anything written by hand. The key is
 * the project's ID ("CS-10").
 */
export function readProjects(root = repoRoot) {
  const projects = readFiles(join(root, "work", "projects"));
  const items = readFiles(join(root, "work", "items"));
  const out = {};
  for (const p of projects) {
    const mine = items.filter((i) => i.project === p.id && i.state !== "dropped");
    const count = (state) => mine.filter((i) => i.state === state).length;
    const row = {
      id: p.id,
      title: p.title,
      total: mine.length,
      done: count("done"),
      inProgress: count("in-progress"),
      planned: count("planned"),
      proposed: count("proposed"),
    };
    out[p.id] = { ...row, state: stateWords(row) };
  }
  return out;
}

const resultsDirectory = (env) =>
  env.BENCH_RESULTS ?? join(homedir(), ".cesium-bench", "results");

/**
 * A scorecard in words, with no measured value in it: a public page may say
 * how a run came out, never the milliseconds or the machine (the `dyno` skill).
 */
export function verdictWords(card) {
  if (!card) {
    return "No scorecard";
  }
  const p = card.primary;
  const scenes = (p?.better ?? 0) + (p?.worse ?? 0);
  const moved =
    p === undefined || p === null
      ? ""
      : p.better > 0 && p.worse === 0
        ? `improved in ${p.better} scenes, worse in none`
        : p.worse > 0 && p.better === 0
          ? `regressed in ${p.worse} scenes, better in none`
          : p.better + p.worse === 0
            ? "no clear change in any scene"
            : `better in ${p.better} scenes, worse in ${p.worse}`;
  const broken = (card.guardrails ?? []).filter((g) => (g.broken ?? []).length);
  const guards =
    broken.length === 0
      ? "no guardrail broken"
      : `guardrails broken: ${broken.map((g) => g.label ?? g.key).join(", ")}`;
  return `${String(card.verdict)}: ${p?.label ?? "the primary metric"} ${moved} (${scenes} of its scenes moved clearly); ${guards}`;
}

/**
 * The runs pinned in Dyno's results store (`dyno pin <id>`, kept in the
 * store's `pins.json`). Each is cited by ID and date, with the verdict in
 * words. The measured values, the machine and the browser are never read out
 * of the file. A store that isn't there has no pins. A pins file that can't be
 * read throws, as Dyno's own clean-up does, rather than showing no pins. A
 * pinned run whose summary isn't in this store is listed as missing, never
 * dropped.
 */
export function readPinnedRuns({ env = process.env } = {}) {
  const directory = resultsDirectory(env);
  if (!existsSync(directory)) {
    return [];
  }
  const runs = [];
  for (const [id, pinned] of readPins(directory)) {
    // A key becomes a file name: never one that leaves the store.
    if (id.includes("/") || id.includes("\\") || id.includes("..")) {
      continue;
    }
    // The legacy folder or the store (CS-734).
    const file = findRunFile(directory, `${id}.summary.json`);
    let summary;
    try {
      if (!file) {
        throw new Error("not in this store");
      }
      summary = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      runs.push({
        id,
        date: null,
        pinned: pinned ? String(pinned).slice(0, 10) : null,
        baseline: null,
        candidate: null,
        valid: 0,
        invalid: 0,
        verdict: "This run's summary is not in this machine's results store",
      });
      continue;
    }
    runs.push({
      id,
      date: String(summary.date).slice(0, 10),
      pinned: pinned ? String(pinned).slice(0, 10) : null,
      baseline: summary.baseline,
      candidate: summary.candidate,
      valid: summary.validity?.valid ?? 0,
      invalid: summary.validity?.invalid ?? 0,
      // A run under loosened quiet bars says so; the bars stay in the store.
      verdict: `${verdictWords(summary.scorecard)}${summary.busyMachine ? "; measured on a busy machine" : ""}`,
    });
  }
  // Newest first; a pin whose run isn't in this store goes last.
  return runs.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
}

/**
 * The header of each tab. `status` says how far the tab goes (the page shows
 * it), `checked` is the day someone last read the tab against the code and the
 * tracker, and `files` are what the tab is written in: a change to any of them
 * after `checked` shows as drift. Change `checked` when you re-read a tab, not
 * when you move a path in it. `pathsMoved` is the day a tab's files changed
 * only to follow a move (CS-835's seven packages; the links through
 * `docsHref`, CS-1145), with the paths
 * checked by test/handbookData.test.ts: drift ignores changes up to that day,
 * and the tab says so. `figures` says what kind of source a tab's measured
 * numbers have when none is a run in `bench/results` or Dyno's store: "spikes"
 * (timings from spike pages, plan notes and design notes, on the machines they name) or
 * "observations" (noise and timings the team saw while building the tool). The
 * tab says so under its status. 2026-11-22 is the day of the review that read those
 * tabs against the code.
 */
export const TAB_HEADERS = {
  overview: {
    status: "current",
    checked: "2026-11-23",
    files: ["overview.tsx", "../goals.tsx", "../costs.tsx"],
  },
  architecture: {
    status: "current",
    checked: "2026-11-29",
    files: ["architecture.tsx", "../modules.tsx"],
  },
  core: {
    status: "sketch",
    checked: "2026-11-22",
    pathsMoved: "2026-11-23",
    files: ["unified.tsx"],
  },
  api: {
    status: "sketch",
    checked: "2026-12-01",
    files: ["api.tsx"],
  },
  reference: {
    status: "current",
    checked: "2026-11-22",
    pathsMoved: "2026-11-23",
    files: ["reference.tsx"],
  },
  differences: {
    status: "current",
    checked: "2026-11-23",
    files: ["differences.tsx", "../whyApi.tsx"],
  },
  compare: {
    status: "current",
    checked: "2026-11-23",
    files: ["compare.tsx", "../apiMap.ts", "../apiMap", "../apiSources.ts"],
  },
  "transform-graph": {
    status: "current",
    checked: "2026-11-29",
    pathsMoved: "2026-12-01",
    files: ["transformGraph.tsx"],
  },
  georeferencing: {
    status: "current",
    checked: "2026-12-05",
    pathsMoved: "2026-11-23",
    files: ["georeference.tsx"],
  },
  precision: {
    status: "current",
    checked: "2026-11-22",
    pathsMoved: "2026-11-23",
    files: ["precision.tsx"],
  },
  clipping: {
    status: "current",
    checked: "2026-11-24",
    files: ["clipping.tsx"],
  },
  scene: {
    status: "current",
    checked: "2026-12-05",
    pathsMoved: "2026-12-01",
    files: ["scene.tsx"],
  },
  breps: {
    status: "sketch",
    checked: "2026-11-24",
    files: ["breps.tsx"],
  },
  tessellation: {
    status: "current",
    checked: "2026-11-24",
    files: ["tessellation.tsx"],
  },
  vector: {
    status: "sketch",
    checked: "2026-11-30",
    pathsMoved: "2026-11-23",
    files: ["vector.tsx"],
  },
  rendering: {
    status: "sketch",
    checked: "2026-11-24",
    files: ["rendering.tsx", "../pipeline.ts"],
  },
  shading: {
    status: "sketch",
    checked: "2026-11-29",
    pathsMoved: "2026-12-01",
    files: ["shading.tsx"],
  },
  shadows: {
    status: "current",
    checked: "2026-11-24",
    files: ["shadows.tsx"],
  },
  cameras: {
    status: "sketch",
    checked: "2026-11-23",
    files: ["cameras.tsx"],
  },
  mobile: {
    status: "sketch",
    checked: "2026-11-22",
    pathsMoved: "2026-11-23",
    files: ["mobile.tsx"],
  },
  selection: {
    status: "sketch",
    checked: "2026-12-04",
    files: ["selection.tsx"],
  },
  ion: {
    status: "sketch",
    checked: "2026-11-29",
    files: ["ion.tsx"],
  },
  benchmarks: {
    status: "sketch",
    checked: "2026-11-23",
    files: ["benchmarks.tsx"],
  },
  dyno: {
    status: "current",
    checked: "2026-11-29",
    pathsMoved: "2026-12-01",
    figures: "observations",
    files: ["dyno.tsx"],
  },
  browsers: {
    status: "current",
    checked: "2026-11-23",
    files: ["compatibility.tsx", "../reach.tsx"],
  },
  specs: {
    status: "sketch",
    checked: "2026-11-24",
    files: ["specs.tsx"],
  },
};

const gitDay = (root, paths) => {
  try {
    return execFileSync(
      "git",
      ["log", "-1", "--format=%cs", "--", ...paths],
      { cwd: root, encoding: "utf8" },
    ).trim();
  } catch {
    return "";
  }
};

const dirtyFiles = (root, paths) => {
  try {
    return (
      execFileSync("git", ["status", "--porcelain", "--", ...paths], {
        cwd: root,
        encoding: "utf8",
      }).trim().length > 0
    );
  } catch {
    return false;
  }
};

/**
 * Each tab's header with its drift: `drift` is the day a file of the tab last
 * changed in git (or `today`'s date, for uncommitted changes), when that is
 * after `checked`, and null when it isn't. A warning, not a failure: a path
 * moved in a tab shows it, and the person who re-reads the tab sets `checked`.
 */
export function readTabHeaders(root = repoRoot, today = new Date()) {
  const tabs = join(root, "handbook", "src", "tabs");
  // The machine's own date, as git's committer dates are.
  const day = today.toLocaleDateString("en-CA");
  const out = {};
  for (const [id, header] of Object.entries(TAB_HEADERS)) {
    const paths = header.files.map((f) => join(tabs, f));
    const changed = dirtyFiles(root, paths) ? day : gitDay(root, paths);
    out[id] = {
      status: header.status,
      checked: header.checked,
      pathsMoved: header.pathsMoved ?? null,
      figures: header.figures ?? null,
      drift:
        changed > [header.checked, header.pathsMoved ?? ""].sort().pop()
          ? changed
          : null,
    };
  }
  return out;
}

/** Everything the handbook reads rather than writes. */
export function readHandbookContent({
  root = repoRoot,
  env = process.env,
  today = new Date(),
} = {}) {
  return {
    projects: readProjects(root),
    pinnedRuns: readPinnedRuns({ env }),
    tabs: readTabHeaders(root, today),
  };
}
