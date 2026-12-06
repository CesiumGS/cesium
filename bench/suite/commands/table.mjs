// dyno's commands (CS-721): one entry per command, with its usage, its
// options and the function that runs it. The dispatcher (dispatch.mjs)
// reads this table for parsing, --help and `capabilities`.
//
// To add a command, add an entry; its module loads only when it runs. To
// add an option to a suite command (say CS-393's settings for `suite run`),
// add it to that command's options below: an option not listed is refused.
// A planned command has `planned: "<item>"`: it is listed, and running it
// exits 3 and names the item that builds it.
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { settingsList } from "../settings.mjs";
import {
  API_VERSION,
  DynoError,
  EXIT,
  EXIT_MEANINGS,
  describe,
} from "./dispatch.mjs";

const o = (help, value, extra = {}) => ({
  help,
  ...(value ? { value } : {}),
  ...extra,
});

/** Options every run takes: what it is for, and the lock (identity.mjs, runLock.mjs). */
const RUN_IDENTITY = {
  purpose: o(
    "dev (default) or baseline: a baseline only from a clean tree on the integration branch",
    "dev|baseline",
  ),
  item: o("the work item the run is for", "CS-n"),
  study: o("the study the run belongs to", "id"),
  classification: o(
    "who may read the result: confidential (default), internal, public or another word",
    "label",
  ),
  destination: o(
    "where it may go: this-machine (default), synced-store or anywhere",
    "where",
  ),
  note: o("what changed", "text"),
  tag: o("tags", "a,b"),
  "no-wait": o("exit instead of waiting for another run's lock"),
};

/** The suite's commands' options (suite.mjs reads them). */
const SUITE_OPTIONS = {
  list: {},
  verify: {},
  fetch: {},
  run: {
    ...RUN_IDENTITY,
    scenes: o("scenes to run", "a,b"),
    engines: o("engines, e.g. 1.146.0,2.0,2.0@main,2.0+sse=32", "list"),
    scenarios: o("scenarios", "cold-orbit,warm-orbit"),
    reps: o("repetitions", "n"),
    motion: o("seconds in motion", "s"),
    baseline: o("the baseline engine", "engine"),
    candidate: o("the candidate engine", "engine"),
    releases: o("a historical sweep: a range or a list", "1.120.0..1.146.0"),
    dpr: o("device pixel ratio", "n"),
    "pixel-ratio": o("render scale", "device|1"),
    sweep: o(
      "a sweep axis: a setting and its values; repeat it for a grid",
      "setting=v1,v2",
      { repeatable: true },
    ),
    "sweep-file": o(
      'axes and, for grids that aren\'t products, points: {"axes":[{"id","values"}],"points"?:[…]}',
      "file.json",
    ),
    reference: o(
      "the sweep's reference: a swept value, or a setting outside the grid",
      "setting=value",
    ),
    "reference-reps": o(
      "how often each reference point runs per repetition (the noise floor)",
      "n",
    ),
    yes: o("run a sweep of more than 60 browser runs"),
    "sweep-engines": o("the engines the sweep applies to", "list"),
    "motion-samples": o("frames in motion", "n"),
    "no-motion-quality": o("skip quality in motion"),
    tier: o(
      "the occasion: scenarios, repetitions and motion quality",
      "quick|standard|full",
    ),
    areas: o("the scenes of these areas", "a,b"),
    changed: o(
      "the scenes of the areas the files changed since ref fall in",
      "ref",
      { optional: true },
    ),
    "no-reuse": o("measure every repetition again"),
    "reuse-days": o("how old a reused repetition may be", "days"),
    "no-early-stop": o("run every repetition"),
    "min-reps": o("repetitions before an early stop", "n"),
    dev: o(
      "the live tree on Vite's dev server instead of a frozen production build",
    ),
    "against-base": o("this tree against its base commit"),
    primary: o("the metric the run is meant to move", "metric"),
    guardrails: o("metrics that must not get worse", "a,b"),
    hypothesis: o("what the run expects", "text"),
    tolerance: o("the guardrails' tolerance", "fraction"),
    "no-capture": o("no filmstrips"),
    probe: o(
      "example scenes: the stretched error, in a second page load (it changes timing)",
      "sse",
    ),
    "settle-cap": o(
      "example scenes: the settle rule's cap, over each scene's own (a capped run is not settled, not failed)",
      "s",
    ),
    "gpu-ticks": o(
      "example scenes: ticks of GPU time per pass after settling (default 120; 0: none)",
      "n",
    ),
    configs: o("(replaced by --engines)", "list", { hidden: true }),
    cesium: o("(replaced by --engines)", "list", { hidden: true }),
  },
  images: {
    ...RUN_IDENTITY,
    "against-base": o(
      "(refused: image checks run the working tree)",
      undefined,
      { hidden: true },
    ),
    scenes: o("scenes", "a,b"),
    scenarios: o("scenarios", "a,b"),
    engine: o("the engine checked", "engine"),
    parity: o("also compare against the parity engine"),
    "parity-engine": o("the parity engine", "engine"),
    update: o("approve changed and new images"),
    reason: o("why, with --update", "text"),
    software: o("SwiftShader instead of the GPU"),
  },
  coldstart: {
    ...RUN_IDENTITY,
    route: o("the page", "/viewer"),
    reps: o("repetitions", "n"),
    port: o(
      "the dev server's port (by default the first free one from 5200 to 5299, as `serve` picks; it says which)",
      "port",
    ),
    board: o("with the board, without, or both", "with,without"),
    profile: o("record a CPU profile"),
    quiet: o("the CPU utility a quiet machine stays under", "percent"),
    "env-file": o("an environment file for the dev server", "file"),
    https: o("serve over HTTPS"),
    url: o("an existing server", "url"),
    "allow-remote-token": o(
      "seed the ion token and the share keys (Google Maps, iTwin) into --url even when it isn't this machine's",
    ),
    roots: o("trees to compare", "a,b"),
    interleave: o("alternate the trees within each repetition"),
    budget: o("the first-frame budget", "ms"),
    "first-pixel": o(
      "measure the time to the first frame with content, by stage (CS-1702), not the first frame",
    ),
    served: o(
      "with --first-pixel: dev, build or both (the dev server, a production build)",
      "dev,build",
    ),
    "no-warm": o("with --first-pixel: skip the warm load after each cold one"),
    wait: o(
      "with --first-pixel: seconds a load may take to show content (45)",
      "seconds",
    ),
    browser: o(
      "the browser channel: msedge (the default), chrome, chromium (BENCH_CHANNEL otherwise)",
      "channel",
    ),
    baseline: o("the baseline configuration", "id"),
    candidate: o("the candidate configuration", "id"),
    hypothesis: o("what the run expects", "text"),
  },
  tests: {
    ...RUN_IDENTITY,
    targets: o(
      "what to time: unit, unit-isolated, integration, full (unit,full by default)",
      "a,b",
    ),
    commits: o(
      "the configurations: tree (this working tree) or revisions, each in its own snapshot worktree (tree by default)",
      "tree,rev",
    ),
    reps: o("repetitions (3)", "n"),
    workers: o("Vitest's --maxWorkers (4, as a train runs the suite)", "n"),
    nice: o("run under nice -n <n> (5, as AGENTS.md asks; 0 for none)", "n"),
    build: o(
      "build each snapshot (`npm run build`, not timed) before timing it; the working tree is never built",
    ),
    baseline: o("the baseline configuration", "id"),
    candidate: o("the candidate configuration", "id"),
    hypothesis: o("what the run expects", "text"),
  },
  workapi: {
    configs: o(
      "the trackers read: live, today, ten-times (all three by default; none reads nothing)",
      "a,b",
    ),
    cold: o("cold repetitions, each on a fresh dev server (3)", "n"),
    warm: o("warm requests per scenario, 250 ms apart (20)", "n"),
    note: o("what changed", "text"),
    tag: o("tags", "a,b"),
    keep: o("keep the fixtures' temporary folder"),
    "no-wait": o("exit instead of waiting for another run's lock"),
    item: o("the work item the run is for", "CS-n"),
  },
  report: {},
  alerts: {
    all: o("include invalid and fixed change points"),
    "fail-on-new": o("exit 1 when an untriaged regression exists"),
  },
  annotate: {
    short: o("a short label", "text"),
    kind: o("machine, data, note or method", "kind"),
    metrics: o("the metrics it concerns", "a,b"),
    date: o("when (ISO)", "date"),
  },
  resummarize: {},
  compare: {
    old: o("the old configuration", "engine"),
    new: o("the new configuration", "engine"),
    metrics: o("metrics", "a,b"),
  },
};

const SUITE_SUMMARIES = {
  list: ["the catalog: scenes, areas and tiers", "dyno suite list"],
  verify: [
    "check the suite's datasets against the catalog (exit 1 on changed or missing)",
    "dyno suite verify",
  ],
  fetch: ["fetch the suite's datasets into the store", "dyno suite fetch"],
  run: [
    "a benchmark run (measures: prefer `dyno measure start suite`)",
    "dyno suite run [options]",
  ],
  images: [
    "image checks against approved baselines (exit 1 on changed or new)",
    "dyno suite images [options]",
  ],
  coldstart: [
    "a page's cold start against its budget",
    "dyno suite coldstart [options]",
  ],
  tests: [
    "a test suite's wall time (a Vitest project or the full suite) at a commit",
    "dyno suite tests [options]",
  ],
  workapi: [
    "the Work board's API read times (measures: prefer `dyno measure start workapi`)",
    "dyno suite workapi [options]",
  ],
  report: ["a run's HTML report", "dyno suite report <results.json>"],
  alerts: [
    "change points across runs, with their triage",
    "dyno suite alerts [--all] [--fail-on-new]",
  ],
  annotate: [
    "a dated note on Dyno's trend charts",
    'dyno suite annotate "text" [options]',
  ],
  resummarize: [
    "rewrite every run's summary after the format changes",
    "dyno suite resummarize",
  ],
  compare: [
    "two configurations, or one across two runs",
    "dyno suite compare <old.json> [new.json] [options]",
  ],
};

/** More for a suite command's --help. */
const SUITE_DETAILS = {
  run: [
    "A sweep (--sweep, repeated, or --sweep-file) runs each 2.0 engine once per",
    "point of the grid of its axes; it prints the points × scenes × repetitions",
    "first and needs --yes above 60 browser runs. --reference <setting>=<value>",
    "marks the reference points; --reference-reps runs them more often. Engine",
    "settings go without their namespace in engine ids too (2.0+sse=32). Settings:",
    ...settingsList({ kind: "bench" }).split("\n"),
    "",
    "Example scenes (group D, catalog/dev.json) run only when --scenes names",
    "them, on 2.0, from the example host page; they take the view. settings and",
    "their example's own param. settings, declared in examples/index.ts",
    "(2.0+param.x=10, --sweep param.x=1,4,10). A run that hits its scene's",
    "settle cap is reported as not settled, with its metrics, not as failed.",
  ],
  tests: [
    "Times Vitest, start to exit, in this working tree or in snapshot worktrees of",
    "the commits named (--commits tree,<rev>), --reps times, alternating them. It",
    "doesn't build unless --build says so: a commit's tests that read build output",
    "fail and are counted (testsFailed), and a repetition with a failed test is",
    "flagged in its validity and gets no wall time. Run it through",
    "`dyno measure start tests`, so it waits for a quiet machine.",
  ],
  workapi: [
    "Reads the Work board's API (/work-api/query.json and count.json) on the live",
    "tracker and on copies of it (today's size, ten times), cold on a fresh dev",
    "server and warm, and writes the times as a run (scene work-board-read). The",
    "script is bench/suite/workApiRun.mjs; run it through `dyno measure start",
    "workapi`, so it waits for a quiet machine and the run lock, and the",
    "completion record names its run.",
  ],
  coldstart: [
    "Its dev server listens on --port. Without --port, dyno picks the first free",
    "port from 5200 to 5299, as `serve` does, and prints the port it chose: a",
    "fixed default could be another executor's leased port. --first-pixel's build",
    "server takes the next port, so it needs two free ones in a row. With --url no",
    "server of its own starts and no port is chosen.",
    "",
    "--first-pixel measures the time to the first frame with content in it, by",
    "stage (module load, workers, WebAssembly, device, pipeline compile rounds,",
    "ion's endpoint, the tileset's root, the first tile, the frame), for New York",
    "City buildings and the default sample (or --route), in the dev server and a",
    "production build (--served), each load cold and warm. On another machine:",
    "dyno suite coldstart --first-pixel --browser chrome --reps 3",
  ],
};

/** The lines a suite command prints are its own; its result is the JSON. */
const suiteCommand = (name) => ({
  summary: SUITE_SUMMARIES[name][0],
  usage: SUITE_SUMMARIES[name][1],
  options: SUITE_OPTIONS[name],
  passthrough: true,
  ...(SUITE_DETAILS[name] ? { details: SUITE_DETAILS[name] } : {}),
  async run({ argv, env }) {
    const { main, SuiteRefusal, SuiteUsage } = await import("./suite.mjs");
    try {
      // The commands that measure run inside the reservation commands.
      const { MEASURING_SUITE_COMMANDS, withReservation } = await import(
        "./measure.mjs"
      );
      if (MEASURING_SUITE_COMMANDS.has(name)) {
        return await withReservation({
          env,
          run: () => main([name, ...argv]),
        });
      }
      return await main([name, ...argv]);
    } catch (error) {
      if (error instanceof SuiteRefusal) {
        throw new DynoError("refused", error.message);
      }
      if (error instanceof SuiteUsage) {
        throw new DynoError("usage", error.message);
      }
      throw error;
    }
  },
});

/** Lab options and the environment variables they set (lab.mjs reads those). */
const LAB_OPTIONS = {
  list: o("the harnesses, without running any"),
  commit: o("serve this commit from a snapshot worktree (BENCH_COMMIT)", "rev"),
  url: o("use an existing server (BENCH_URL)", "origin"),
  port: o(
    "its own server's port (BENCH_PORT; 5191 or the next free one by default)",
    "n",
  ),
  headed: o("show the browser (BENCH_HEADED)"),
  channel: o(
    "the browser channel (BENCH_CHANNEL; msedge by default)",
    "channel",
  ),
  changed: o(
    "also run the gated suites (irWgsl for packages/core/src/ir) the files changed since ref call for; with no suite named, runs only those",
    "ref",
    { optional: true },
  ),
  "allow-remote-token": o(
    "seed the ion token and the share keys (Google Maps, iTwin) into --url even when it isn't this machine's (BENCH_ALLOW_REMOTE_TOKEN)",
  ),
};

/** The options a measurement's kind takes. */
const MEASURE_KIND_OPTIONS = {
  suite: SUITE_OPTIONS.run,
  images: SUITE_OPTIONS.images,
  coldstart: SUITE_OPTIONS.coldstart,
  tests: SUITE_OPTIONS.tests,
  workapi: SUITE_OPTIONS.workapi,
  lab: {},
};

const MEASURE_OPTIONS = {
  caller: o("the program asking (status reports it as via: caller)", "name"),
  "no-queue": o("refuse instead of waiting when the machine isn't quiet"),
  "fake-wait": o("fake: polls spent waiting for quiet (0)", "n"),
  "fake-lock-wait": o(
    "fake: polls spent waiting for the run lock after it starts (0; refused for lab, which takes no lock)",
    "n",
  ),
  "fake-steps": o("fake: polls spent running (2)", "n"),
  "fake-outcome": o("fake: how it ends (done)", "done|failed"),
};

/** Splits `measure start` arguments into its own options and its kind's. */
function splitMeasureArgs(tokens) {
  const own = [];
  const rest = [];
  for (let i = 0; i < tokens.length; i++) {
    const name = tokens[i].startsWith("--") ? tokens[i].slice(2) : undefined;
    if (name && Object.hasOwn(MEASURE_OPTIONS, name)) {
      own.push(tokens[i]);
      if (MEASURE_OPTIONS[name].value) {
        own.push(tokens[++i]);
      }
    } else {
      rest.push(tokens[i]);
    }
  }
  return { own, rest };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const measurementLines = (m) => [
  `${m.handle}: ${m.state} (${m.kind}${m.args.length ? ` ${m.args.join(" ")}` : ""}; ${m.target}, asked by ${m.requested_by.caller ?? m.requested_by.via}, ${m.for_seconds} s)`,
  ...(m.run_id
    ? [`result ${m.run_id}${m.verdict ? `: ${m.verdict}` : ""}`]
    : []),
  ...(m.busy_machine ? [m.busy_machine] : []),
  ...(m.completion
    ? []
    : [`follow it: ${m.status_command.replace(/ --json$/, "")}`]),
];

/** The completion record's fields, for `capabilities`. */
const COMPLETION_FIELDS = [
  "api_version",
  "event",
  "handle",
  "state",
  "kind",
  "target",
  "requested_by",
  "requested",
  "started",
  "finished",
  "duration_s",
  "run_id",
  "result_id",
  "verdict",
  "exit_code",
  "refused",
  "quiet_bars",
  "busy_machine",
  "result_command",
];

/** A study command whose module loads only when it runs (studies.mjs). */
const studyCommand = (name, spec) => ({
  ...spec,
  async run(ctx) {
    const module = await import("./studies.mjs");
    return module[name](ctx);
  },
});

/** The pre-registration options `study new` takes (studies.mjs, KIND_FIELDS). */
const STUDY_FIELDS = {
  baseline: o("comparison: what the candidate is compared against", "engine"),
  candidate: o("comparison, feasibility: the change", "engine"),
  axes: o("sweep: the settings it varies", "a,b"),
  reference: o(
    "sweep: the reference point; calibration: the reference",
    "setting=value",
  ),
  primary: o(
    "one to three, each with its direction and minimum effect (a fraction)",
    "metric:lower|higher:effect",
  ),
  guardrails: o(
    "each with its margin (a fraction) or a bound",
    "metric:margin,…",
  ),
  secondary: o("metrics corrected for multiple comparisons", "a,b"),
  criteria: o("feasibility: what feasible means", "metric<=budget,…"),
  tolerances: o(
    "calibration: each quantity's error tolerance",
    "metric<=tolerance,…",
  ),
  runs: o("runs per arm (default: from --noise and the minimum effect)", "n"),
  order: o("paired-interleaved (the only order)", "order"),
  stopping: o("fixed (default) or sequential (always-valid intervals)", "rule"),
  alpha: o("the false-positive rate (0.05)", "fraction"),
  power: o("the chance to see the minimum effect (0.8)", "fraction"),
  noise: o(
    "the noise floor: one paired log ratio's standard deviation, from an A/A run",
    "fraction",
  ),
  "aa-run": o("the A/A run that measured the noise floor", "run-id"),
  prior: o(
    "the prior on the effect (default normal:0:<noise>)",
    "normal:mean:sd",
  ),
  health: o(
    "the health bar runs must pass (default power:ac,thermal:nominal)",
    "power:ac,load:n,thermal:nominal,battery:pct",
  ),
};

const dateOption = {
  date: o("the date to write (default today)", "YYYY-MM-DD", { hidden: true }),
};

const DEVICE_COMMANDS = {
  enroll: {
    summary: "give this machine its identity: a random ID, your alias, its hardware and class",
    usage: "dyno device enroll --alias <name> [--label text] [--class c]",
    options: {
      alias: o(
        "a short role-like name (laptop-a); never the host name or the user name",
        "name",
      ),
      label: o("a display name, free text", "text"),
      class: o("the hardware class (default: gpu vendor, architecture and form)", "class"),
    },
    details: [
      "Once per machine. Writes device.json and legacy.json beside the results store",
      "(BENCH_DEVICE_DIR, default ~/.cesium-bench), outside the repository. The ID is random",
      "and says nothing about the machine; the alias is fixed afterward, so run ids stay",
      "valid. Earlier runs whose CPU, cores, memory and GPU match read under the device;",
      "no result file changes. --json prints { enrolled, device, legacyRuns }.",
    ],
    async run(ctx) {
      const { enroll } = await import("./device.mjs");
      return enroll(ctx);
    },
  },
  show: {
    summary: "this machine's device, and whether its hardware changed since enrollment",
    usage: "dyno device show",
    details: [
      "--json prints { enrolled, device, hardwareChanged, legacyRuns }; for a machine that",
      "isn't enrolled, { enrolled: false, hardwareKey, class }.",
    ],
    async run(ctx) {
      const { show } = await import("./device.mjs");
      return show(ctx);
    },
  },
  list: {
    summary: "the devices the store's runs came from",
    usage: "dyno device list",
    details: [
      "Reads each run's record. Runs from before ids are listed under the machine alias",
      "in their file name, or as (before ids). --json prints { devices: [{ id, alias,",
      "class, runs, claimedLegacy, enrolled, here }] }.",
    ],
    async run(ctx) {
      const { list } = await import("./device.mjs");
      return list(ctx);
    },
  },
};

const STUDY_COMMANDS = {
  new: studyCommand("studyNew", {
    summary:
      "create a study: its question, kind, instruments and pre-registration",
    usage:
      'dyno study new <slug> --kind <kind> --item CS-n --question "…" [--hypothesis "…"] [--instruments a,b] [fields]',
    args: [{ name: "slug", required: true }],
    options: {
      kind: o("comparison, sweep, feasibility or calibration", "kind"),
      item: o("the item the study serves", "CS-n"),
      title: o("a short title (default: the question)", "text"),
      question: o("what the study asks", "text"),
      hypothesis: o(
        "what it expects, stated before any run that tests it",
        "text",
      ),
      instruments: o("the instruments whose runs it draws on (suite)", "a,b"),
      ...STUDY_FIELDS,
      ...dateOption,
    },
    details: [
      "The id is today's date and the slug; one that exists on any local branch is refused.",
      "Each kind writes down what it needs before results, and new refuses a missing one",
      "(exit 2, naming each): a comparison needs --baseline, --candidate, --primary",
      "(metric:direction:effect), --guardrails (with margins) and --noise (runs come from",
      "the power analysis unless --runs says). See work/studies/README.md.",
    ],
  }),
  note: studyCommand("studyNote", {
    summary: "add a dated observation",
    usage: 'dyno study note <id> "…"',
    args: [
      { name: "id", required: true },
      { name: "text", required: true, variadic: true },
    ],
    options: dateOption,
  }),
  attach: studyCommand("studyAttach", {
    summary: "add earlier runs as evidence (the runs stay as they are)",
    usage: "dyno study attach <id> <run> [run…]",
    args: [
      { name: "id", required: true },
      { name: "run", required: true, variadic: true },
    ],
  }),
  verdict: studyCommand("studyVerdict", {
    summary:
      "compute the verdict from the pre-stated criteria and record it, with its citations",
    usage:
      'dyno study verdict <id> --cite <run>:"what it showed" [--reasoning "…"] [--decision CS-n] [--outcome o --override "why"]',
    args: [{ name: "id", required: true }],
    options: {
      cite: o(
        "a run and what it showed, with numbers and units (repeat it)",
        "run:text",
        {
          repeatable: true,
        },
      ),
      reasoning: o("the reasoning, in prose", "text"),
      decision: o("the decision item the verdict informs", "CS-n"),
      outcome: o(
        "supported, refuted or inconclusive, when it differs from the computed one",
        "outcome",
      ),
      override: o(
        "why the outcome differs from the computed verdict (kept in the file)",
        "text",
      ),
    },
    details: [
      "The verdict is computed: each device a stratum; runs failing the health bar are",
      "excluded and named; a missing instrument's runs make it inconclusive. Citing an",
      "invalid run, a recording, a run from another device or one not in this store warns.",
      "Recording a verdict doesn't close the decision it informs: that stays the owner's.",
    ],
  }),
  abandon: studyCommand("studyAbandon", {
    summary: "abandon an open study, saying why",
    usage: 'dyno study abandon <id> --reason "…"',
    args: [{ name: "id", required: true }],
    options: { reason: o("why", "text"), ...dateOption },
  }),
  reopen: studyCommand("studyReopen", {
    summary:
      "reopen a concluded or abandoned study (git keeps the old verdict)",
    usage: 'dyno study reopen <id> --reason "…"',
    args: [{ name: "id", required: true }],
    options: { reason: o("why", "text"), ...dateOption },
  }),
  show: studyCommand("studyShow", {
    summary: "a study, its evidence and its verdict so far",
    usage: "dyno study show <id> [--branch b]",
    args: [{ name: "id", required: true }],
    options: {
      branch: o("read it from another local branch (read-only)", "branch"),
    },
  }),
  check: studyCommand("studyCheck", {
    summary: "check every study file in this worktree (exit 1 on errors)",
    usage: "dyno study check",
  }),
  power: studyCommand("studyPower", {
    summary:
      "the runs a comparison needs, from a noise floor and a minimum effect",
    usage:
      "dyno study power --noise <fraction> --effect <fraction> [--alpha a] [--power p]",
    options: {
      noise: o(
        "one paired difference's standard deviation (an A/A run's)",
        "fraction",
      ),
      effect: o(
        "the minimum effect worth detecting, in the same units",
        "fraction",
      ),
      alpha: o("the false-positive rate (0.05)", "fraction"),
      power: o("the chance of seeing the effect (0.8)", "fraction"),
    },
  }),
};

const dataLines = (data) => [
  ...data.datasets.map((d) =>
    d.state === "current"
      ? `  ${d.name}: format ${d.found}, current`
      : `  ${d.name}: ${d.message}`,
  ),
  data.out_of_date.length
    ? `${plural(data.out_of_date.length, "dataset")} out of date: measuring is refused until fixed`
    : `every dataset is current${data.missing.length ? ` (${data.missing.length} not built)` : ""}`,
];

const RESULTS_LIST = {
  summary: "list the store's results, newest first (reads summaries only)",
  usage:
    "dyno results [--kind k] [--commit sha] [--scene s] [--tag t] [--pinned] [--since date] [--until date] [--purpose p] [--item CS-n] [--branch b] [--limit n]",
  options: {
    kind: o("bench, images, coldstart, tests, recording or lab", "kind"),
    commit: o("the result's commit starts with this", "sha"),
    scene: o("results that include this scene", "scene"),
    tag: o("results with this tag", "tag"),
    pinned: o("only pinned results"),
    since: o("from this date on (UTC)", "YYYY-MM-DD"),
    until: o("up to the end of this date (UTC)", "YYYY-MM-DD"),
    purpose: o("dev or baseline", "purpose"),
    item: o("results made for this item", "CS-n"),
    branch: o("results from this branch", "branch"),
    limit: o("the newest n results", "n"),
  },
  details: [
    "Reads each result's summary, never its samples. --json prints { runs: [{ id, date,",
    "kind, purpose, commit, branch, item, study, machine, controller, target_machine,",
    "scenes, tags, validity, note, pinned }], results: the same list, total }; total counts the\n    matches before --limit.",
    "`dyno runs` is the old name and does the same.",
  ],
  async run(ctx) {
    const { runs } = await import("./runs.mjs");
    return runs(ctx);
  },
};

export const TABLE = {
  capabilities: {
    summary:
      "what this dyno can do: its commands, targets, states, exit codes, what each suite costs and how long results are kept",
    usage: "dyno capabilities",
    details: [
      "--json adds `suites`: for each measurement kind, estimated_duration_s and cost",
      "{ machine_time_s, exclusive, lock, gpu, needs_quiet }, from the measurements on record",
      "(the median running time of its latest finished ones, with `basis` saying how many);",
      "\"unknown\" where none is on record. The estimate leaves out the waits before a",
      "measurement starts (a quiet machine, a queue, the run lock).",
      "`retention` says how long results are kept: the rule is data in the store's settings.",
    ],
    async run({ fake, env }) {
      const { hooksConfigured } = await import("../hooks.mjs");
      const { storeDirectory } = await import("./measure.mjs");
      const commands = describe(TABLE);
      const { suiteEstimates } = await import("../suiteCosts.mjs");
      const { describeRetention, retentionPolicy, RetentionError } = await import(
        "../storage/retention.mjs"
      );
      const suites = suiteEstimates({ env, fake });
      let retention;
      try {
        retention = describeRetention(retentionPolicy(env));
      } catch (error) {
        if (!(error instanceof RetentionError)) {
          throw error;
        }
        retention = { problem: error.message };
      }
      const flat = [];
      const walk = (list) => {
        for (const c of list) {
          if (c.subcommands) {
            walk(c.subcommands);
          } else {
            flat.push(c);
          }
        }
      };
      walk(commands);
      return {
        fake,
        targets: [
          { id: "local", kind: "this machine", available: !fake },
          { id: "fake", kind: "simulated, deterministic", available: true },
        ],
        states: ["busy", "waiting-for-quiet", "quiet"],
        measurement_states: [
          "waiting-for-quiet",
          "queued",
          "waiting-for-lock",
          "running",
          "done",
          "failed",
          "canceled",
        ],
        measurement_kinds: Object.keys(MEASURE_KIND_OPTIONS),
        // Whether each local hook is set (hooks.json in the store, the
        // owner's): never the commands (CS-1747).
        hooks: {
          file: "<DYNO_STATE>/hooks.json (the fake target's under fake/)",
          ...hooksConfigured(storeDirectory({ env, fake })),
        },
        completion_record: {
          file: "<DYNO_STATE>/events.jsonl, one JSON object per line; also `completion` in measure status",
          fields: COMPLETION_FIELDS,
        },
        suites,
        retention,
        commands: flat,
        exit_codes: EXIT_MEANINGS,
        lines: [
          `dyno, api_version ${API_VERSION}${fake ? " (fake target)" : ""}`,
          ...flat.map(
            (c) =>
              `  ${c.command.padEnd(22)}${c.state === "planned" ? `planned (${c.item})` : c.summary}`,
          ),
          "",
          ...suites.map(
            (x) =>
              `  ${x.id.padEnd(10)}${
                x.estimated_duration_s === "unknown"
                  ? "duration unknown (none on record)"
                  : `about ${x.estimated_duration_s} s, from ${plural(x.basis.measurements, "measurement")} on record`
              }; ${x.cost.exclusive ? "runs alone" : "shares the machine"}, waits for quiet`,
          ),
          retention.problem
            ? `retention: ${retention.problem}`
            : `retention: ${retention.statement}`,
        ],
      };
    },
  },
  status: {
    summary:
      "busy, waiting-for-quiet or quiet; who measures and for how long; whether measuring is allowed",
    usage: "dyno status [--exit-code]",
    details: [
      "busy: a measurement runs. waiting-for-quiet: one is queued behind other work;",
      "start no heavy work (tests, builds) and let what runs finish. quiet: neither.",
      "Each queued entry has its own state: waiting-for-quiet, queued (behind another",
      "measurement) or waiting-for-lock (it holds no run lock yet: another run does).",
      "A measurement reads running only once it holds the lock and measures, so key",
      "anything that must run during a measurement, such as a load generator, to running.",
      "machine.quiet_enough says whether a queued measurement may start: foreground",
      "CPU per core, background CPU per core and the GPU's busy share under their",
      "bars (DYNO_QUIET_FOREGROUND, DYNO_QUIET_BACKGROUND, DYNO_QUIET_GPU); where the",
      "CPU can't be split by priority, the load average decides (DYNO_QUIET_LOAD).",
      "macOS's preemptible system work (Photos and media analysis, Spotlight indexing)",
      "isn't counted; status names the largest such processes it left out.",
      "measure.allowed is false while any dataset is out of date (dyno data status).",
    ],
    options: {
      "exit-code": o(
        "exit 4 (refused) while a measurement runs or waits, 0 when quiet: a gate for heavy work",
      ),
    },
    async run({ fake, env, opts = {} }) {
      const { measureStatus } = await import("./measure.mjs");
      const { dataRefusals, dataStatus } = await import("./status.mjs");
      const state = measureStatus({ env, fake });
      const data = await dataStatus({ fake, env });
      const refusals = dataRefusals(data);
      const current = state.current;
      const cpu = state.machine.cpu;
      const gpu = state.machine.gpu;
      return {
        ...state,
        ...(opts["exit-code"] && state.state !== "quiet"
          ? { exitCode: EXIT.refused }
          : {}),
        targets: [{ id: state.target, state: state.state }],
        data: { out_of_date: data.out_of_date, missing: data.missing },
        measure: { allowed: refusals.length === 0, reasons: refusals },
        lines: [
          `${state.state}${current ? `: ${current.handle ?? current.command} (asked by ${current.caller ?? current.via}, ${current.for_seconds} s)` : ""}`,
          ...state.waiting.map(
            (w) =>
              `  ${w.state}: ${w.handle} (${w.kind}, asked by ${w.caller ?? w.via}, ${w.for_seconds} s)`,
          ),
          `machine: ${state.machine.quiet_enough ? "quiet enough to measure" : `not quiet (${state.machine.reasons.join("; ")})`}`,
          cpu.read
            ? `  CPU: foreground ${cpu.foreground_cores} cores (${cpu.foreground_per_core} per core, quiet below ${cpu.foreground_quiet_below}); background ${cpu.background_cores} cores (${cpu.background_per_core} per core, ${cpu.background_counted ? `quiet below ${cpu.background_quiet_below}` : "not counted"})`
            : `  CPU: ${cpu.note}`,
          ...(cpu.read && cpu.preemptible_cores > 0
            ? [
                `  excluded as preemptible (macOS system work that yields to foreground work, not counted): ${cpu.preemptible_cores} cores (${cpu.preemptible_per_core} per core), largest ${cpu.preemptible_processes.map((p) => `${p.name} ${p.cores} (pid ${p.pid})`).join(", ")}`,
              ]
            : []),
          gpu.read
            ? `  GPU: ${gpu.busy_percent}% busy (quiet below ${gpu.quiet_below}%)`
            : `  GPU: ${gpu.note}`,
          refusals.length
            ? `measuring refused: ${refusals.join(" ")}`
            : "data: current",
        ],
      };
    },
  },
  data: {
    summary:
      "setup's datasets: their recorded formats against what this code reads",
    children: {
      status: {
        summary:
          "each dataset's format, current or out of date, and the command that fixes it (exit 1 when one is out of date)",
        usage: "dyno data status",
        details: [
          "Setup stays the repository's: `npm run setup` and `npm run sky -- build` fix",
          "what this reports. The same list is Dyno's Problems.",
        ],
        async run({ fake, env }) {
          const { dataStatus } = await import("./status.mjs");
          const data = await dataStatus({ fake, env });
          return {
            ...data,
            exitCode: data.out_of_date.length ? 1 : 0,
            lines: dataLines(data),
          };
        },
      },
    },
  },
  docs: {
    summary: "the Docs page: the handbook's tabs in Dyno, and their export",
    children: {
      export: {
        summary:
          "build the handbook as one self-contained HTML page, checked for anything private (hitld publish check)",
        usage: "dyno docs export [--skip-check]",
        details: [
          "The same export as the Docs page's \"Export one page\": the figures are",
          "regenerated from their sources, the page is built into handbook/dist/, and",
          "`hitld publish check` runs on it. A page that fails a step is deleted.",
          "It is refused while `dyno status` says busy or waiting-for-quiet, and its",
          "steps run at nice -n 5.",
          "A page `hitld publish check` couldn't really check (no private terms on this",
          "machine) is held in handbook/dist/unchecked/ too.",
        ],
        options: {
          "skip-check": o(
            "leave out `hitld publish check`, where hitld's private list isn't (CI): the page goes to handbook/dist/unchecked/ and is never offered by the Docs page; never hand it out",
          ),
        },
        async run({ opts }) {
          const { exportDocs } = await import("../docsExport.mjs");
          try {
            const out = await exportDocs({
              buildOnly: Boolean(opts["skip-check"]),
              onLine: (line) => process.stderr.write(`${line}\n`),
            });
            return {
              ...out,
              lines: [
                `${out.name} (${(out.bytes / (1024 * 1024)).toFixed(1)} MB): ${out.check?.message ?? `built, not checked${out.unchecked ? ` (${out.unchecked})` : ""}: it is in handbook/dist/unchecked/`}`,
              ],
            };
          } catch (error) {
            const { DocsRefused } = await import("../docsExport.mjs");
            if (error instanceof DocsRefused) {
              throw new DynoError("refused", error.message);
            }
            throw new DynoError(
              "problem",
              error instanceof Error ? error.message : String(error),
            );
          }
        },
      },
    },
  },
  storage: {
    summary: "the stores outside the repository",
    children: {
      status: {
        summary: "each store's folder, size and file count",
        usage: "dyno storage status",
        details: [
          "Then the results store (CS-734): each device's runs and events, the blobs, the",
          "keyring's versions (never a key) and the outbox. No remote is configured yet.",
          "--json adds { results_store: { path, device, devices, blobs, outbox, keyring, remote } }.",
        ],
        async run({ fake, env }) {
          const { bytesLabel, storageStatus } = await import("./status.mjs");
          const out = await storageStatus({ fake, env });
          const { fakeStoreStatus, storeLines, storeStatus } = await import(
            "./storage.mjs"
          );
          const store = fake ? fakeStoreStatus() : storeStatus({ env });
          return {
            ...out,
            results_store: store,
            lines: [
              ...out.stores.map(
                (s) =>
                  `  ${s.name.padEnd(13)}${s.exists ? `${bytesLabel(s.bytes)} in ${plural(s.files, "file")}` : "none yet"}  ${s.path}`,
              ),
              ...storeLines(store, bytesLabel),
            ],
          };
        },
      },
    },
  },
  suite: {
    summary:
      "the benchmark suite: its catalog, runs, image checks, cold starts, test-suite times and reports",
    children: Object.fromEntries(
      Object.keys(SUITE_OPTIONS).map((n) => [n, suiteCommand(n)]),
    ),
  },
  lab: {
    summary:
      "the Lab's harnesses: spikes, benchmarks and parity suites (bench/results)",
    usage:
      "dyno lab [suite ...] [--changed [ref]] [--commit rev] [--url origin] [--port n] [--headed] [--channel c] | --list",
    args: [{ name: "suite", variadic: true }],
    options: LAB_OPTIONS,
    details: [
      "With no suite, runs every one. Pages read some settings from the environment",
      "(GROUP, MODELS_ONLY, ION_ASSET, AT, SCENARIOS, POLICIES, THROTTLE, ALLOC_GLARE, …;",
      "see suite/commands/lab.mjs).",
      "--commit serves a snapshot worktree under .bench/, with that commit's own",
      "workspace packages (@cesium/*); third-party packages are the worktree's when",
      "the lockfiles agree, else the snapshot installs its own. Suites that load 1.x",
      "(baseline, parity) load the pinned one, cesium-1x, at every commit.",
      "--changed [ref] adds the gated suites the files changed since ref (HEAD by default,",
      "uncommitted files included) call for: irWgsl for a change under packages/core/src/ir",
      "(labGate.mjs). With no suite named and none called for, it runs nothing.",
      "A failing case of a gated suite exits 1 and names the case and its error ratio.",
    ],
    async run({ args, opts, env }) {
      const { LAB_SUITES, LabRefusal, LabUsage, main } =
        await import("./lab.mjs");
      if (opts.list) {
        if (args.length) {
          throw new DynoError("usage", "--list takes no suites");
        }
        return { suites: LAB_SUITES, lines: LAB_SUITES.map((s) => `  ${s}`) };
      }
      for (const name of args) {
        if (!LAB_SUITES.includes(name)) {
          throw new DynoError(
            "usage",
            `unknown suite "${name}" (dyno lab --list)`,
          );
        }
      }
      if (opts.changed) {
        const { changedFiles } = await import("../areas.mjs");
        const { suitesToRun } = await import("../labGate.mjs");
        const ref = opts.changed === true ? "HEAD" : String(opts.changed);
        const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
        const files = changedFiles(root, ref);
        args = suitesToRun(args, files);
        if (args.length === 0) {
          return {
            suites: [],
            changed: files.length,
            lines: [
              `no gated suite for the ${files.length} files changed since ${ref}`,
            ],
          };
        }
      }
      const settings = {
        commit: "BENCH_COMMIT",
        url: "BENCH_URL",
        port: "BENCH_PORT",
        headed: "BENCH_HEADED",
        channel: "BENCH_CHANNEL",
        "allow-remote-token": "BENCH_ALLOW_REMOTE_TOKEN",
      };
      for (const [option, variable] of Object.entries(settings)) {
        if (opts[option] !== undefined) {
          env[variable] = opts[option] === true ? "1" : String(opts[option]);
        }
      }
      try {
        // A lab run measures: it runs inside the reservation commands.
        const { withReservation } = await import("./measure.mjs");
        return await withReservation({ env, run: () => main(args, { env }) });
      } catch (error) {
        if (error instanceof LabUsage) {
          throw new DynoError("usage", error.message);
        }
        if (error instanceof LabRefusal) {
          throw new DynoError("refused", error.message);
        }
        throw error;
      }
    },
  },
  serve: {
    summary:
      "Dyno's dev server, detached: a free port per worktree, or the owner's 5190 (the handbook's own server is retired: it is Dyno's Docs page)",
    children: {
      start: {
        summary: "start one detached (again: says where the running one is)",
        usage:
          "dyno serve start <dyno|handbook> [--port n] [--owner] [--wait s]",
        details: [
          "Dyno's Docs page (#/docs) regenerates the handbook's figures on its first",
          "visit, not at start: in full in a fresh worktree, so that visit takes longer.",
          "`handbook` is refused: its own server is retired (CS-1145).",
        ],
        args: [
          { name: "server", required: true, choices: ["dyno", "handbook"] },
        ],
        options: {
          port: o(
            "this port (refused if anything listens on it, or it is the owner's)",
            "n",
          ),
          owner: o(
            "the owner's server, on 5190 or 5199: from the main checkout only",
          ),
          wait: o("seconds until it must answer (90)", "s"),
        },
        async run({ args, opts, env }) {
          const { startServer, serversDirectory } = await import("./serve.mjs");
          const out = await startServer({
            directory: serversDirectory(env),
            name: args[0],
            port: opts.port === undefined ? undefined : portNumber(opts.port),
            owner: Boolean(opts.owner),
            wait: opts.wait === undefined ? 90 : Number(opts.wait),
          });
          const s = out.server;
          return {
            ...out,
            lines: [
              `${s.name}: ${s.url} (${out.started ? "started" : "already running"}, pid ${s.pid}; log ${s.log})`,
            ],
          };
        },
      },
      stop: {
        summary:
          "stop one dyno started (only after checking its port is its own)",
        usage: "dyno serve stop <dyno|handbook> [--port n] [--owner]",
        args: [
          { name: "server", required: true, choices: ["dyno", "handbook"] },
        ],
        options: {
          port: o("which, when this worktree has more than one", "n"),
          owner: o("the owner's server: from the main checkout only"),
        },
        async run({ args, opts, env }) {
          const { stopServer, serversDirectory } = await import("./serve.mjs");
          const out = await stopServer({
            directory: serversDirectory(env),
            name: args[0],
            owner: Boolean(opts.owner),
            port: opts.port === undefined ? undefined : portNumber(opts.port),
          });
          return {
            ...out,
            lines: [
              out.stopped
                ? `stopped ${out.id} on ${out.port} (pid ${out.pid})`
                : `nothing stopped: ${out.reason}`,
            ],
          };
        },
      },
      status: {
        summary: "every server on record: port, pid, whether it answers, whose",
        usage: "dyno serve status",
        async run({ env }) {
          const { serverStatus, serversDirectory } =
            await import("./serve.mjs");
          const out = await serverStatus({ directory: serversDirectory(env) });
          return {
            ...out,
            lines: out.servers.length
              ? out.servers.map(
                  (s) =>
                    `  ${s.id.padEnd(16)}${s.url}  ${s.alive ? (s.answering ? "answering" : "running, not answering") : "not running"}  ${s.owner ? "the owner's" : s.mine ? "this worktree's" : (s.worktree ?? "")}`,
                )
              : ["no servers on record"],
          };
        },
      },
      logs: {
        summary: "the end of a server's log",
        usage:
          "dyno serve logs <dyno|handbook> [--port n] [--owner] [--lines n]",
        args: [
          { name: "server", required: true, choices: ["dyno", "handbook"] },
        ],
        options: {
          port: o("which, when this worktree has more than one", "n"),
          owner: o("the owner's server"),
          lines: o("how many lines (40)", "n"),
        },
        async run({ args, opts, env }) {
          const { serverLogs, serversDirectory } = await import("./serve.mjs");
          const out = serverLogs({
            directory: serversDirectory(env),
            name: args[0],
            owner: Boolean(opts.owner),
            port: opts.port === undefined ? undefined : portNumber(opts.port),
            lines: opts.lines === undefined ? 40 : Number(opts.lines),
          });
          return { ...out, lines_shown: out.lines.length, lines: out.lines };
        },
      },
    },
  },
  measure: {
    summary:
      "measurements a program starts and watches: asynchronous, with a handle",
    children: {
      start: {
        summary:
          "queue a measurement until the machine is quiet; returns its handle at once",
        usage:
          "dyno measure start <suite|images|coldstart|tests|workapi|lab> [its options] [--caller name] [--no-queue]",
        args: [
          {
            name: "kind",
            required: true,
            choices: Object.keys(MEASURE_KIND_OPTIONS),
          },
        ],
        options: MEASURE_OPTIONS,
        // Its kind's options follow it: checked in `run`.
        passthrough: "raw",
        details: [
          "suite is `dyno suite run`, images `suite images`, coldstart `suite coldstart`, tests `suite tests`, workapi `suite workapi`, lab `dyno lab`;",
          "their options follow the kind. Refused (exit 4) while any dataset is out of date.",
          "Poll `measure status`, or read the completion record (a line in",
          "<DYNO_STATE>/events.jsonl). The owner's local hooks.json in that folder can name",
          "a completion command, run once when it ends (done, failed or canceled) with the",
          "handle as its last argument, and reservation commands: `before` runs once the",
          "machine is quiet and refuses the measurement (it ends failed, with `refused`) if it",
          "fails; `after` runs on every end. `dyno capabilities` says which are set, never what",
          "they are. --fake simulates it: each start, status",
          "or cancel moves a simulated minute and every fake measurement one step.",
        ],
        async run({ argv, fake, env }) {
          const [kind, ...tokens] = argv;
          if (!kind || kind.startsWith("--")) {
            throw new DynoError(
              "usage",
              "missing <kind>: suite, images, coldstart, tests, workapi or lab",
            );
          }
          if (!Object.hasOwn(MEASURE_KIND_OPTIONS, kind)) {
            throw new DynoError(
              "usage",
              `<kind>: one of ${Object.keys(MEASURE_KIND_OPTIONS).join(", ")}, not "${kind}"`,
            );
          }
          const { own, rest } = splitMeasureArgs(tokens);
          const { parseOptions, checkPassthrough } =
            await import("./dispatch.mjs");
          const { opts } = parseOptions(own, MEASURE_OPTIONS);
          let args;
          if (kind === "lab") {
            const { LAB_SUITES } = await import("./lab.mjs");
            for (const t of rest) {
              if (t.startsWith("--") || !LAB_SUITES.includes(t)) {
                throw new DynoError(
                  "usage",
                  `lab measurements take suite names only, not ${t} (dyno lab --list)`,
                );
              }
            }
            args = rest;
          } else {
            args = checkPassthrough(rest, MEASURE_KIND_OPTIONS[kind]);
          }
          if (kind !== "lab") {
            // A hypothesis needs a study, and a study must be ready before
            // a measurement is queued (the run checks it again).
            const named = (option) => {
              const at = args.indexOf(`--${option}`);
              return at < 0 ? undefined : (args[at + 1] ?? true);
            };
            const { studyForRun } = await import("./studies.mjs");
            try {
              studyForRun(
                { hypothesis: named("hypothesis"), study: named("study") },
                { env },
              );
            } catch (error) {
              throw new DynoError(error.kind ?? "usage", error.message);
            }
          }
          if (!fake && Object.keys(opts).some((k) => k.startsWith("fake-"))) {
            throw new DynoError(
              "usage",
              "--fake-wait, --fake-lock-wait, --fake-steps and --fake-outcome are for --fake",
            );
          }
          const { startMeasurement } = await import("./measure.mjs");
          const m = await startMeasurement({ kind, args, opts, env, fake });
          return { ...m, lines: measurementLines(m) };
        },
      },
      status: {
        summary:
          "a measurement's state, and its completion record once it ends",
        usage: "dyno measure status <handle>",
        args: [{ name: "handle", required: true }],
        async run({ args, fake, env }) {
          const { measurementStatus } = await import("./measure.mjs");
          const m = measurementStatus({ handle: args[0], env, fake });
          return { ...m, lines: measurementLines(m) };
        },
      },
      cancel: {
        summary: "cancel a measurement that hasn't ended",
        usage: "dyno measure cancel <handle>",
        args: [{ name: "handle", required: true }],
        async run({ args, fake, env }) {
          const { cancelMeasurement } = await import("./measure.mjs");
          const m = cancelMeasurement({ handle: args[0], env, fake });
          return {
            ...m,
            lines: [
              `${m.handle}: ${m.canceled ? "canceled" : `already ${m.state}`}`,
            ],
          };
        },
      },
      list: {
        summary: "every measurement on record",
        usage: "dyno measure list",
        async run({ fake, env }) {
          const { describeMeasurement, listMeasurements, storeDirectory } =
            await import("./measure.mjs");
          const now = Date.now();
          const all = listMeasurements(storeDirectory({ env, fake })).map((r) =>
            describeMeasurement(r, now),
          );
          return {
            measurements: all,
            lines: all.length
              ? all.map((m) => `  ${m.handle}  ${m.state}  ${m.kind}`)
              : ["no measurements"],
          };
        },
      },
      _work: {
        hidden: true,
        summary: "the local worker (measure start runs it)",
        usage: "dyno measure _work <handle>",
        args: [{ name: "handle", required: true }],
        async run({ args, env }) {
          const { work } = await import("./measure.mjs");
          const record = await work({ handle: args[0], env });
          return { handle: record.handle, state: record.state };
        },
      },
    },
  },
  result: {
    summary:
      "results in the results store: who measured what, how long it is kept; measured values only with --values",
    children: {
      list: {
        summary: "the latest results",
        usage: "dyno result list [--limit n]",
        options: { limit: o("how many (20)", "n") },
        async run({ opts, fake, env }) {
          const { listResults } = await import("./result.mjs");
          const out = listResults({
            env,
            fake,
            limit: opts.limit === undefined ? 20 : Number(opts.limit),
          });
          return {
            ...out,
            results: out.runs,
            lines: out.runs.length
              ? out.runs.map(
                  (r) =>
                    `  ${r.id}  ${r.purpose ?? ""}  ${r.item ?? r.verdict ?? ""}`,
                )
              : ["no results"],
          };
        },
      },
      show: {
        summary:
          "a result's identity, machines, retention and verdict; its measured values with --values",
        usage: "dyno result show <result-id> [--values]",
        args: [{ name: "result-id", required: true }],
        options: {
          values: o(
            "include measured values (never paste them in a public pull request)",
          ),
        },
        details: [
          "--json prints { run, result, status, retention, label, verdict, … }: `run` and `result`",
          "are the same object ({ id, result_id, controller, target_machine, … }); `status` is",
          "kept or pruned. controller is the machine that drove the measurement and",
          "target_machine the machine measured, opaque strings (the same today, \"unknown\"",
          "where a result names none). retention says how long results are kept, what is pruned",
          "and when (pinned results and results a study cites excepted: the rule is data in",
          "the store's settings). A pruned result is reported as pruned, with its date and why.",
        ],
        async run({ args, opts, fake, env }) {
          const { showResult } = await import("./result.mjs");
          const out = showResult({
            id: args[0],
            values: Boolean(opts.values),
            env,
            fake,
          });
          if (out.status === "pruned") {
            return {
              ...out,
              lines: [
                `${out.result.id}: pruned ${out.pruned.pruned_at}${out.pruned.reason ? ` (${out.pruned.reason})` : ""}`,
                "its files are gone; this record stays",
              ],
            };
          }
          const v = out.verdict;
          const r = out.retention;
          return {
            ...out,
            lines: [
              `${out.run.id} (${out.run.purpose}${out.run.item ? `, ${out.run.item}` : ""})`,
              `controller ${out.run.controller}, target ${out.run.target_machine}`,
              typeof v === "string"
                ? `verdict: ${v}`
                : v
                  ? `verdict: ${v.verdict}; ${v.primary.label} ${v.primary.moved}`
                  : "verdict: none (no scene measured by both engines)",
              // Loosened quiet bars: the verdict says it (CS-1410).
              ...(out.busy_machine ? [out.busy_machine] : []),
              r.problem
                ? `retention: ${r.problem}`
                : `retention: ${r.statement}${r.prunable_after ? ` May be pruned after ${r.prunable_after.slice(0, 10)}.` : ""}`,
              ...(out.report ? [`report: ${out.report}`] : []),
            ],
          };
        },
      },
      label: {
        summary:
          "a result's classification label; with --classification or --destination, relabel it (an event)",
        usage:
          "dyno result label <result-id> [--classification label] [--destination where] [--reason text]",
        args: [{ name: "result-id", required: true }],
        options: {
          classification: o(
            "who may read the result: confidential, internal, public or another word",
            "label",
          ),
          destination: o(
            "where it may go: this-machine, synced-store or anywhere",
            "where",
          ),
          reason: o("why, kept with the event", "text"),
        },
        async run({ args, opts, fake, env }) {
          const { labelResult } = await import("./result.mjs");
          const out = labelResult({
            id: args[0],
            classification: opts.classification,
            destination: opts.destination,
            reason: opts.reason,
            env,
            fake,
          });
          const l = out.label;
          return {
            ...out,
            lines: [
              `${out.run}: ${l.classification}, ${l.destination} (${l.source})`,
              ...(out.from
                ? [`was: ${out.from.classification}, ${out.from.destination}`]
                : []),
            ],
          };
        },
      },
      fetch: {
        summary:
          "copy one of a result's files out of the store; refused where its label doesn't allow",
        usage: "dyno result fetch <result-id> <file> --to <path>",
        args: [
          { name: "result-id", required: true },
          { name: "file", required: true },
        ],
        options: {
          to: o("a folder or a file path (never inside a git working tree for a confidential result)", "path"),
        },
        async run({ args, opts, fake, env }) {
          const { fetchResult } = await import("./result.mjs");
          if (typeof opts.to !== "string") {
            throw new DynoError("usage", "fetch needs --to <path>");
          }
          const out = fetchResult({
            id: args[0],
            file: args[1],
            to: opts.to,
            env,
            fake,
          });
          return {
            ...out,
            lines: [
              `${out.run}: ${out.file} (${out.bytes} bytes, ${out.label.classification}) copied`,
            ],
          };
        },
      },
      pin: {
        summary: "keep a result from being pruned, with the reason",
        planned: "CS-736",
      },
      unpin: { summary: "let a pinned result be pruned again", planned: "CS-736" },
    },
  },
  analysis: {
    summary:
      "verdicts over stored runs, each with its noise estimate: compare two runs, a metric's trend, the commit a regression came in",
    children: {
      compare: {
        summary:
          "two runs on one device: faster, slower or can't tell per metric, with noise",
        usage:
          "dyno analysis compare <first> <second> [--metric a,b] [--scene s] [--config candidate|baseline] [--min-change f] [--values]",
        args: [
          { name: "first", required: true },
          { name: "second", required: true },
        ],
        options: {
          metric: o(
            "metrics to judge, comma-separated (default: every metric with a trend)",
            "a,b",
          ),
          scene: o("only this scene", "scene"),
          config: o(
            "which configuration of each run to compare: candidate (default) or baseline",
            "which",
          ),
          "min-change": o(
            "the smallest change called, as a fraction (0.03)",
            "fraction",
          ),
          values: o(
            "include each cell's medians and the devices' raw hardware strings (they carry machine details)",
          ),
        },
        details: [
          "Judges the second run against the first, scene by scene, from each run's own",
          "repetitions (a 95 percent bootstrap interval of the ratio of medians). A cell is",
          "'faster' or 'slower' only when the interval excludes 1 and the change is at least",
          "--min-change; with fewer than 3 repetitions, a zero baseline or an interval that",
          "spans 1 it is 'cant-tell', with its reason. Every metric is lower-is-better, so",
          "'faster' is a lower value. A metric's verdict adds 'mixed' (some scenes faster,",
          "some slower). The noise is the repetition-to-repetition spread inside each run:",
          "precision, not accuracy; agreement between two runs can share the same error.",
          "Runs from different devices are refused (exit 4). A run without a device ID is",
          "matched on its alias, class and hardware, and the output says so.",
          "--json prints { first, second, device, configuration, min_change, metrics: [{",
          "metric, verdict, scenes: { faster, slower, cant_tell }, geomean, noise, cells: [{",
          "scene, scenario, verdict, ratio, interval, noise: { first, second }, reason }] }],",
          "notes, trust: { loosened_bars, by_run: { first, second } }, caveat,",
          "values_included }. Medians and the raw hardware string (in device, and in the",
          "refusal's payload) appear only with --values. A run measured under loosened",
          "quiet bars is flagged in trust and in the text verdict ('busy machine'), not refused.",
        ],
        async run({ args, opts, fake, env }) {
          const { compareRuns } = await import("./analysis.mjs");
          return compareRuns({
            first: args[0],
            second: args[1],
            opts,
            env,
            fake,
          });
        },
      },
      trend: {
        summary:
          "a metric across baseline runs, per device, with change points and noise",
        usage:
          "dyno analysis trend <metric> [--scene s] [--config setup] [--device d] [--purpose baseline|dev|all] [--limit n] [--min-change f] [--values]",
        args: [{ name: "metric", required: true }],
        options: {
          scene: o("only this scene (or scene|scenario)", "scene"),
          config: o("only this setup, such as 2.0 or 1.147.0", "setup"),
          device: o("only this device (its alias, or the start of its ID)", "d"),
          purpose: o("baseline (default), dev or all", "purpose"),
          limit: o("the newest n runs of each series (100)", "n"),
          "min-change": o(
            "the smallest change point reported, as a fraction (0.03)",
            "fraction",
          ),
          values: o("include each series' medians (they carry machine details)"),
        },
        details: [
          "One series per device, scene and scenario, setup and configuration family: a",
          "trend never mixes devices. Each lists its runs (id, date, commit, noise) and its",
          "change points (E-Divisive means, changepoints.mjs, as `dyno suite alerts` uses):",
          "the runs on either side, the ratio and its interval, and p. The permutation p",
          "decides a change point, with --min-change; the interval is reported, and 'separated'",
          "says whether it excludes 1, but it does not decide (alerts use the same rule).",
          "Runs with warnings or loosened quiet bars stay in their series and are counted in",
          "each series' trust. A series with fewer than 6 runs says 'too-few-runs': can't",
          "tell. Every metric is lower-is-better.",
          "--json prints { metric, series: [{ device, scene, setup, runs, noise, status,",
          "change_points: [{ verdict, change, interval, p, separated, before, after, from,",
          "to }], below_threshold, trust: { runs_with_warnings, runs_on_busy_machine } }],",
          "change_points, runs_considered, skipped_runs, caveat }.",
        ],
        async run({ args, opts, fake, env }) {
          const { trendOf } = await import("./analysis.mjs");
          return trendOf({ metric: args[0], opts, env, fake });
        },
      },
      bisect: {
        summary: "the commit a regression came in",
        usage: "dyno analysis bisect",
        planned: "CS-325",
        needs: [
          "an alert (from `dyno suite alerts`) or a metric, a scene, and a good and a bad commit",
          "the commit range between them, in order, from the runs' commits",
          "a snapshot of each commit to measure (`dyno lab --commit <rev>` shows how a snapshot runs)",
          "a measurement of the affected scenes on a commit inside the range, through `dyno measure start`, on the device that saw the change",
          "a verdict per step from `dyno analysis compare`, so a step counts only when it is not \"can't tell\"",
          "a rule for a range that never separates: name the last good and first bad commit and say it can't tell",
        ],
        details: [
          "Automatic bisection is CS-325. Until it lands, this prints what CS-325 needs and",
          "exits 3. `dyno suite alerts` gives the commit range of a change point, and",
          "`dyno analysis compare` judges two runs.",
        ],
      },
    },
  },
  study: {
    summary: "studies: a question, its runs and its answer",
    children: STUDY_COMMANDS,
  },
  studies: {
    summary: "list studies (here; --all-branches adds other local branches)",
    usage:
      "dyno studies [--item CS-n] [--status open|concluded|abandoned] [--kind k] [--all-branches]",
    options: {
      item: o("only the studies serving this item", "CS-n"),
      status: o("open, concluded or abandoned", "status"),
      kind: o("comparison, sweep, feasibility or calibration", "kind"),
      "all-branches": o(
        "also studies that exist only on other local branches (read through git, read-only)",
      ),
    },
    details: [
      "--json prints { studies: [{ id, title, kind, item, status, created, instruments,",
      "question, outcome, decision, holds_for, branch, path, uncommitted, valid }] }:",
      "the tracker reads it (studies --item CS-<n> --json).",
    ],
    async run(ctx) {
      const { studiesList } = await import("./studies.mjs");
      return studiesList(ctx);
    },
  },
  results: RESULTS_LIST,
  runs: {
    ...RESULTS_LIST,
    summary: "the old name of `dyno results` (it does the same)",
    usage: RESULTS_LIST.usage.replace("dyno results", "dyno runs"),
  },
  show: {
    summary: "one result's identity, verdict and cells (dyno result show, with its pin)",
    usage: "dyno show <id> [--values]",
    args: [{ name: "id", required: true }],
    options: {
      values: o("the measured values too (they carry machine details)"),
    },
    details: [
      "--json prints what dyno result show prints, with kind, scenes, note and pinned",
      "added to `run`. An id the store doesn't hold is refused (exit 1), naming it.",
    ],
    async run(ctx) {
      const { show } = await import("./runs.mjs");
      return show(ctx);
    },
  },
  pin: {
    summary: "pin a run so the store's clean-up keeps it (--unpin undoes it)",
    usage: "dyno pin <id> [--unpin]",
    args: [{ name: "id", required: true }],
    options: { unpin: o("remove the pin") },
    details: [
      "The pin is kept in pins.json in the results store. Pinning twice, or unpinning",
      "a run that isn't pinned, changes nothing and says so. --json prints",
      "{ id, pinned, changed }.",
    ],
    async run(ctx) {
      const { pin } = await import("./runs.mjs");
      return pin(ctx);
    },
  },
  device: {
    summary: "this machine's identity: enroll it, show it, list the store's devices",
    children: DEVICE_COMMANDS,
  },
  runner: {
    summary: "the runner that takes measurements from a queue",
    planned: "CS-407",
  },
  store: {
    summary: "the shared results store and the authority",
    planned: "CS-406",
  },
};

function portNumber(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DynoError("usage", `--port: a port number, not "${value}"`);
  }
  return port;
}

/** Runs dyno with the process's arguments: bench/dyno.mjs. */
export async function cli(argv = process.argv.slice(2)) {
  const { dispatch } = await import("./dispatch.mjs");
  return dispatch(argv, { table: TABLE, env: process.env });
}
