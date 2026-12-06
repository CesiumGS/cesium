import type { ReactNode } from "react";
import { count, data } from "../data.ts";
import { Board, type BoardStep } from "../diagram.tsx";
import {
  C,
  CodeBlock,
  DataTable,
  Figure,
  Note,
  Page,
  Section,
  Written,
} from "../parts.tsx";
import { docsHref } from "../nav.ts";

const SHOTS = import.meta.glob("../../shots/*.webp", {
  query: "?inline",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** A capture of the app, following the page's theme where both exist. */
function Shot({
  name,
  alt,
  narrow = false,
}: {
  name: string;
  alt: string;
  narrow?: boolean;
}) {
  const light = SHOTS[`../../shots/${name}-light.webp`];
  const dark = SHOTS[`../../shots/${name}-dark.webp`];
  if (!light && !dark) {
    return null;
  }
  return (
    <div className={narrow ? "dyno-shot narrow" : "dyno-shot"}>
      {light ? (
        <img
          className={dark ? "only-light" : undefined}
          src={light}
          alt={alt}
          decoding="async"
        />
      ) : null}
      {dark ? (
        <img
          className={light ? "only-dark" : undefined}
          src={dark}
          alt={light ? "" : alt}
          decoding="async"
        />
      ) : null}
    </div>
  );
}

const QUESTIONS = [
  {
    q: "Did this change make us slower?",
    a: (
      <>
        <C>cli.mjs run --changed --tier standard</C> runs the scenes the change
        can touch. Compare shows it per scene, with intervals.
      </>
    ),
  },
  {
    q: "When did this metric move, and in which commits?",
    a: "Trends follows it run to run, and Alerts names the commit range of each change it finds.",
  },
  {
    q: "Which release got slower?",
    a: (
      <>
        <C>cli.mjs run --releases 1.120.0..1.146.0</C> runs a range of CesiumJS
        releases, and Analysis plots each metric against them.
      </>
    ),
  },
  {
    q: "Does this tileset select the same tiles as 1.x?",
    a: "A scene's live view counts, in its selection by depth, each engine's tiles per level and how many only one draws. It can tint tiles by which engine selects them. The Lab's selection parity pages test it.",
  },
  {
    q: "Does this look the same?",
    a: (
      <>
        <C>cli.mjs images --parity</C> checks 2.0 against 1.x, and against its
        own approved images. Images shows what changed, with a FLIP heatmap, to
        approve or reject.
      </>
    ),
  },
  {
    q: "What does this setting do to everything else?",
    a: (
      <>
        <C>--sweep maximumScreenSpaceError=8,16,32</C> varies one parameter, and
        Analysis draws every metric against it.
      </>
    ),
  },
  {
    q: "Why does this content load slowly, or look wrong?",
    a: "The Viewer opens any content in one engine at a time, with the inspector showing what it draws, streams and holds.",
  },
];

const PIECES: BoardStep[] = [
  {
    id: "engines",
    lane: 0,
    row: 0,
    title: "Engines",
    body: "A CesiumJS release, the working tree, or either engine built at a git ref, with settings such as stepwise selection.",
  },
  {
    id: "scenes",
    lane: 0,
    row: 1,
    title: "Scenes",
    body: `A catalog of content and camera paths, with its licenses. Public, plus a private manifest if you have one.`,
  },
  {
    id: "runner",
    lane: 1,
    row: 0,
    title: "The runner",
    body: (
      <>
        <C>cli.mjs</C> freezes the tree into a production build. It then
        alternates the engines over repetitions, each in a fresh browser
        context, waiting for the machine to cool and go quiet.
      </>
    ),
  },
  {
    id: "images",
    lane: 1,
    row: 1,
    title: "Image checks",
    body: (
      <>
        <C>cli.mjs images</C> captures each check once settled, against an
        approved image per renderer class.
      </>
    ),
  },
  {
    id: "results",
    lane: 2,
    row: 0,
    rows: 2,
    title: "Results, outside the repository",
    body: (
      <>
        One record and a summary per run. On an enrolled device they go to{" "}
        <C>~/.cesium-bench/store/runs/</C>, under the device's ID, with
        screenshots stored once by a keyed hash. Triage, notes, pins and image
        approvals are events per device. Older runs stay in{" "}
        <C>~/.cesium-bench/results</C>, read as they are. Each run records its
        device (a random ID and an alias you choose, never the host name or user
        name), its configuration and the machine's state, such as the power
        source. They carry machine details, so they stay on your machine.
      </>
    ),
  },
  {
    id: "readers",
    lane: 3,
    row: 0,
    title: "Views that read results",
    body: "Overview, Trends, Runs and reports, Compare, Alerts, Scenes, Images, Analysis and Work. The command line reads the same files.",
  },
  {
    id: "live",
    lane: 3,
    row: 1,
    title: "Views that run engines live",
    body: "A scene's live view, the Viewer, Examples and Lab, for looking. They load the engines directly, and don't write results.",
  },
];

interface ViewNote {
  name: string;
  partly?: string;
  what: ReactNode;
  when: string;
  how: string;
  shot?: { name: string; alt: string; narrow?: boolean };
}

const GROUPS: readonly { title: string; views: readonly ViewNote[] }[] = [
  {
    title: "Results",
    views: [
      {
        name: "Overview",
        what: "The latest ordinary run against 1.x: whether it can be trusted, which budgets it meets, and what needs a look, such as new regressions and images to review.",
        when: "The first look of the day, or after a run.",
        how: "Overview in the rail, or g o.",
        shot: {
          name: "overview",
          alt: "Dyno's Overview: the latest run's verdict and budgets, what to look at, and recent runs.",
        },
      },
      {
        name: "Trends",
        what: "Every metric run to run, with intervals, a control band, budgets, and notes where the hardware or settings changed. A panel can split by scene, and clicking a point opens that run. A view can be saved or shared by its URL.",
        when: "To follow a metric over time, or see whether a change has held.",
        how: "Trends in the rail, or g t.",
        shot: {
          name: "trends",
          alt: "Dyno's Trends: a list of runs beside charts of each headline metric, run to run.",
        },
      },
      {
        name: "Runs and a run's report",
        what: "Every run with its commit, note, hardware, verdict and headline changes. A report leads with validity and a scorecard, then forest plots, conditions over the run, frame timelines along the camera path, and a filmstrip with FLIP.",
        when: "To understand one run, or to find one.",
        how: "Runs in the rail, or g r. Runs start from the command line: the app can't start a measured one.",
        shot: {
          name: "report",
          alt: "A run's report in Dyno: its validity, then a scorecard with guardrails, then budgets.",
        },
      },
      {
        name: "Compare",
        what: "Two runs per scene, as a forest plot per metric, with the overall change in words. It warns when render settings or versions differ, and refuses a timing verdict between two devices.",
        when: "Before and after a change, commit to commit.",
        how: "Select two runs in Runs, or follow a link from an alert.",
        shot: {
          name: "compare",
          alt: "Dyno's Compare: two runs picked at the top, metric chips, and a forest plot per metric.",
        },
      },
      {
        name: "Alerts",
        what: "Each significant change across runs, with its commit range and the series around it, and a triage state: new, acknowledged, expected, invalid or fixed. One change across several scenes is one card.",
        when: "To catch regressions nobody was looking for.",
        how: "Alerts in the rail, or g a. A badge counts new ones.",
      },
    ],
  },
  {
    title: "Scenes",
    views: [
      {
        name: "Scenes",
        partly:
          "A scene an engine can't draw shows as not run for that engine: point clouds and splats in 2.0, and instancing at this scale in 1.x.",
        what: "The catalog as cards, each with its best results per engine. A scene's page adds its history, the changes that moved it, a filmstrip over time, and its content and licenses.",
        when: "To see what's measured, or how one scene has changed.",
        how: "Scenes in the rail, or g s. A scene's page opens with the scene live, then its content and licenses, then its results.",
      },
      {
        name: "A scene, live",
        partly:
          "Picks show per engine: a click picks in that pane, and each engine's inspector shows its own, so comparing means clicking in both. It loads ion scenes: the generated fleet failed here with \"not an ion dataset\". There's no capture of it on this page, since most of its scenes show licensed content.",
        what: "A catalog scene live in one or two engines side by side. Play or scrub the benchmark's camera path, or fly with linked cameras. Pause streaming, tint tiles by depth or by which engine selects them, show bounding volumes, and read the tile table: selection by depth, with how many tiles only one engine draws.",
        when: "To see why two engines differ. It's for looking, since the two share a GPU and main thread, and it says so.",
        how: "The top of a scene's page, or a link from a report to that place on the path.",
      },
      {
        name: "Viewer and the inspector",
        what: "Any content in one engine at a time, with settings beside it for selection, lighting, globe and rendering. The inspector over it has sections for problems, frame (CPU and GPU time together), streaming and its load timeline, the content pipeline and mix, memory, the GPU, the last pick and a recorder.",
        when: "To debug content or try settings, with the whole machine for one engine.",
        how: "Viewer in the rail, or g v. An app can also attach the inspector itself.",
        shot: {
          name: "inspector",
          alt: "Dyno's inspector panel: CPU and GPU time per tick, a sparkline per GPU pass, and streaming counts.",
          narrow: true,
        },
      },
      {
        name: "Images",
        what: "Image regression: changed and new checks first, as a queue. Each shows baseline and new image side by side, with a swipe, a flicker toggle and the FLIP heatmap, plus 1.x for a parity run. Approving updates the baseline.",
        when: "After a change that might alter what's drawn.",
        how: "Images in the rail, or g i, after a run of cli.mjs images.",
      },
      {
        name: "Examples",
        what: "What 2.0 is for, one use case each, with its source: real-time tracks, translucency, the Slang playground, b-reps and CSG solid modeling, frames and projections, design coordinates on the globe, vertical exaggeration, clipping and sections, clip effects, and the transform graph gallery.",
        when: "To see a feature working, or read how it's used.",
        how: "Examples in the rail, or g x.",
      },
    ],
  },
  {
    title: "Workbench",
    views: [
      {
        name: "Analysis",
        what: "Two tabs. Sweeps plots each metric against a varied parameter or a range of releases. Machines shows the latest run on each machine.",
        when: "To tune a setting, find which release changed something, or compare machines.",
        how: "Analysis in the rail, or g n, after a sweep or runs on several machines.",
      },
      {
        name: "Devices",
        what: "In the Overview: the latest ordinary run on each device, candidate against baseline per headline metric, as a geometric mean over scenes of that device's own run. A line above says whether the devices agree, and never averages them. How each engine scales across GPUs shows where it is bound.",
        when: "To see whether a result holds on another GPU.",
        how: "Devices in the Overview.",
      },
      {
        name: "Work and Projects",
        what: "The work items of this repository on the branch Dyno is served from, read and never edited here: what waits on a decision, what is ready, what is moving and what is blocked. Projects shows each project as a row on one grid, by its next release.",
        when: "To see what the measurements are for, and what depends on them.",
        how: "Work in the rail.",
      },
      {
        name: "Agents",
        what: "The coding agents' records, as the work tracker keeps them: the merge queue with each entry's state, the quotas with what is left of each, the latest steps of the dispatch gate and the watchdog, and the tokens spent per milestone and per item. Each card names its source and when it was read; the page checks the records' versions and says so when they differ. It reads only.",
        when: "To see whether the agents can keep working, what waits to land, and what the work has cost.",
        how: "The Agents tab on the Work page.",
      },
      {
        name: "Lab",
        what: "Focused pages, one engine behavior each: parity checks, costs, and spikes. These are the pages the scripted suites open, and in the app they're for looking.",
        when: "To look closely at one behavior.",
        how: "Lab in the rail, or g l.",
        shot: {
          name: "lab",
          alt: "Dyno's Lab: a list of parity checks, microbenchmarks and spikes.",
        },
      },
    ],
  },
  {
    title: "Getting around",
    views: [
      {
        name: "Getting started",
        what: "Checks the setup live: WebGPU, the 1.x builds and the results folder. It gives one command for a first run, and says where to look after it.",
        when: "On a new machine. It also appears where a view has no runs.",
        how: "The rail's footer.",
      },
      {
        name: "The ion token",
        what: "One token for every view, example, Lab page and benchmark. Paste it for this session, or remember it on this device. It's never shown once saved, and never goes into a URL, a report or the console. A headless run reads its own copy when it starts, from the environment or the repository's env files (a worktree whose env files don't set it reads the main checkout's; a dev server reads its own files only), else the one remembered here, and puts it into each page as it loads.",
        when: "To load ion content. Without one, the evaluation token reaches public assets only.",
        how: "The rail's footer.",
      },
      {
        name: "Go to, and shortcuts",
        what: "A palette that finds views, scenes, examples, Lab pages and runs by name, and keyboard shortcuts for each view.",
        when: "Any time.",
        how: "Ctrl K for the palette, and ? for the shortcuts.",
      },
    ],
  },
];

/** What each axis of a result is, and how thinly it's sampled. */
const axes = (scenes: number, scenarios: number) => [
  {
    axis: "Scene and scenario",
    varies: `${scenes} scenes in the public catalog, ${scenarios} scenarios, and private ones if you have a manifest`,
    kept: "Named in every result. A series is one scene, or one scene and scenario.",
    sampled:
      "A full tier runs every scene. Quick and standard run a few, chosen by what changed.",
    thin: false,
  },
  {
    axis: "Engine, version and settings",
    varies:
      "A release, the working tree, or a git ref, with settings after + such as 2.0+stepwise",
    kept: "A pinned release, so a new release starts a new trend line. Settings are part of the name.",
    sampled:
      "2.0 against one pinned release by default. Others when asked for, by sweep.",
    thin: false,
  },
  {
    axis: "Content and link",
    varies:
      "Datasets pinned by hash, or streamed live, and a fast or throttled link",
    kept: "A run refuses a mirrored dataset whose hash changed. Streamed content can change underneath, so a run counts its requests and bytes.",
    sampled:
      "Most of the catalog runs over the live network, and only one suite throttles. See the network, below.",
    thin: true,
  },
  {
    axis: "Environment",
    varies: "GPU, CPU, memory, OS, browser, driver and display",
    kept: "A series is keyed by the GPU's description alone, and Compare warns on that. The fuller machine key is only used for reusing stored runs.",
    sampled: "Thin: one browser, a few machines, mostly laptops.",
    thin: true,
  },
  {
    axis: "Repetition",
    varies:
      "Usually 3, alternating engines. Stored ones reused, or stopped early",
    kept: "Reuse needs the same machine, method, build, settings, scene and data, and never applies to the candidate.",
    sampled:
      "Thin for small changes: a 3% difference needs every repetition, and three still isn't many.",
    thin: true,
  },
];

const SLICES: readonly { view: string; cells: readonly string[] }[] = [
  {
    view: "Trends",
    cells: ["Pick one", "A line each", "A series each", "Over time"],
  },
  {
    view: "Compare",
    cells: ["Each scene", "Pick one", "Refuses across", "Two runs"],
  },
  {
    view: "Alerts",
    cells: ["Each scene", "Each setup", "Each device", "Finds changes"],
  },
  {
    view: "Analysis: sweeps",
    cells: ["Each scene", "Varies", "One", "One run"],
  },
  {
    view: "Overview: devices",
    cells: ["Across scenes", "Two", "Each", "Latest"],
  },
  {
    view: "Scenes",
    cells: ["One card each", "Best of each", "One, or a line each", "History"],
  },
];

const WATCHES = [
  "On NVIDIA, through nvidia-smi: GPU and memory clocks, temperature, power, utilization, the driver's slowdown reasons, and headroom under the throttle limit.",
  "On Windows, through its counters: CPU speed against nominal, how busy the machine is, the power plan, and battery or AC.",
  "From the browser: the WebGPU adapter with its features and limits, the WebGL renderer, and the software stack.",
  "It acts on some of this: it waits for the GPU to cool to within 3 °C of idle, for up to a minute, and for the CPU to go quiet, for up to 30 s. It holds a wake lock on Windows.",
  "It flags the rest: a warning if a run throttled or came within 5 °C of the limit, and a note when one engine's conditions differed, by more than 3 °C at the start, a share of 0.2 thermal slowdowns, or 10% CPU speed.",
];

const BROWSER_LIMITS = [
  "Clock speeds and power states. The browser can't set them, and Dyno only reads them, on the machines above. Timings aren't scaled by clock, because the relation isn't linear.",
  "Other work on the machine. It waits for quiet, and can't stop an update or a scan starting mid-run.",
  "Timer resolution. Chrome quantizes GPU timestamps to 100 µs unless a developer flag is set, so the runner sets it, and small passes need many draws per reading. The page's own clock is coarsened to 0.1 ms, so very small CPU numbers are upper bounds.",
  "Vsync, which hides anything under 16.7 ms. So an uncapped scenario runs in a second browser, with no frame-rate limit. Since 1.x has no GPU timer in Chromium, that's the only view of its GPU-bound cost. A scene can skip a scenario with a stated reason: the 100,000 milk trucks skip the uncapped one, because the GPU is shared with other apps and an uncapped run there queued enough work to lose the device. Every run lists its skips.",
  "The network for streamed content. Philadelphia's first content ranged 1.3 to 2.7 s for 1.x alone over the live network.",
];

const RUNNER_NEEDS = [
  "Locked GPU clocks, where the driver allows it. Laptops often don't.",
  "CPU minimum and maximum processor state at 100%, in a high-performance plan.",
  'The driver\'s "prefer maximum performance", and laptop power sharing off where possible.',
  "AC power, a fixed display refresh, and updates, indexing and scans paused.",
  "A machine doing nothing else, and GPUs that shared CI doesn't have.",
];

const FUTURE: BoardStep[] = [
  {
    id: "source",
    lane: 0,
    row: 0,
    planned: true,
    title: "Source, tiler, tileset",
    body: "Each dataset records its source and how it was derived: tiler, version and settings. So a tiler change becomes a comparable run of the same source.",
  },
  {
    id: "store",
    lane: 0,
    row: 1,
    planned: true,
    title: "An asset store",
    body: "Versioned object storage with access control, a registry, and dataset cards with previews, behind today's manifest schema.",
  },
  {
    id: "catalog",
    lane: 0,
    row: 2,
    title: "Catalog and pinned datasets",
    body: "Built: scenes on datasets with hashes and licenses.",
  },
  {
    id: "runners",
    lane: 1,
    row: 0,
    planned: true,
    title: "Dedicated runners",
    body: "Machines configured once, with real GPUs, running nightly and on each merge.",
  },
  {
    id: "matrix",
    lane: 1,
    row: 1,
    planned: true,
    title: "A wider matrix",
    body: "Across OS, browser, GPU vendor and driver, and device class, with native runtimes as adapters.",
  },
  {
    id: "cli",
    lane: 1,
    row: 2,
    title: "The runner today",
    body: "Built: by hand or by script, on one machine at a time.",
  },
  {
    id: "results",
    lane: 2,
    row: 0,
    planned: true,
    title: "A results store and dashboard",
    body: "A time series the whole team reads, in place of files on one machine.",
  },
  {
    id: "alerts",
    lane: 2,
    row: 1,
    title: "Change points and alerts",
    body: (
      <>
        Built: <C>cli.mjs alerts --fail-on-new</C> is ready for a nightly job.
        There isn't a nightly job yet.
      </>
    ),
  },
  {
    id: "bisect",
    lane: 2,
    row: 2,
    planned: true,
    title: "Automatic bisection",
    body: "Finds the commit, with traces attached on a regression and comments on pull requests.",
  },
  {
    id: "reports",
    lane: 2,
    row: 3,
    planned: true,
    title: "Shared public reports",
    body: "Once publishing results is cleared.",
  },
];

const ENV_RECORDED = [
  "OS version, CPU model and cores, and total memory.",
  "Browser and version, its flags, headed or headless, and viewport and device scale.",
  "The WebGPU adapter's vendor, architecture, device and description, with whether it's a fallback, its features, limits and WGSL features.",
  "The WebGL renderer string, for 1.x.",
  "Screen size, device pixel ratio, and refresh rate as measured from animation frames.",
  "On NVIDIA: driver version, top clocks, power limit, and temperature limits.",
  "On Windows: power plan, and AC or battery.",
  "Node, Playwright and Vite versions, with the engine builds.",
];

const ENV_BROWSER = [
  "The WebGPU backend, such as D3D12, Metal or Vulkan. WebGPU doesn't report it directly, and only the WebGL renderer string hints at it.",
  "Connection hints from the Network Information API. These are coarse, and network conditions are read per request instead.",
];

const ENV_OS = [
  "GPU driver version on anything but NVIDIA.",
  "Bus information: PCIe generation and width, and whether a laptop's GPU has a shared link.",
  "GPU memory type and clocks, VBIOS version, and a laptop's power-sharing state.",
  "System memory speed and channels, and the machine's model.",
  "Which display a window is on, its true refresh mode, and any HDR state.",
  "Live clocks, temperature and throttling on Apple, AMD and Intel GPUs. Apple needs administrator rights for these.",
];

const NETWORK = [
  {
    what: "Live servers, for most catalog scenes",
    state: "Built",
    badge: "api-renamed",
    means:
      "Most of the catalog's datasets stream from ion each run, from a cold cache, over whatever link the machine has. A CDN's bad moment lands in the result: Philadelphia's first content ranged 1.3 to 2.7 s for 1.x alone. A run counts requests and bytes, but the ion CDN hides per-request timing from pages (the plan's follow-up 4).",
  },
  {
    what: "Local files, for what can be redistributed",
    state: "Built",
    badge: "api-renamed",
    means:
      "Generated and sample content comes from a local store, checked by hash, with no network dependency. Today that's the fleet and the milk truck.",
  },
  {
    what: "A throttled link, in one suite",
    state: "Built",
    badge: "api-renamed",
    means: (
      <>
        <C>bench/run.mjs lod</C> and <C>lod-matrix.mjs</C> delay responses at
        Playwright's request router, as a shared 20 Mbit/s link with 80 ms
        latency and no HTTP cache. That router also sees workers, which
        Chromium's network emulation can't attach to. The tiles still come from
        the live server, so this adds a limit and doesn't remove the server's
        variation.
      </>
    ),
  },
  {
    what: "A simulated network: tiles from a local server, with shaped links",
    state: "Planned",
    badge: "goal-open",
    means:
      "Content from the local store, through a server that shapes latency, bandwidth and HTTP/2 per connection, for main threads and workers in both engines, so a result doesn't depend on a live server. Only where licenses allow mirroring: Google's tiles stay live.",
  },
  {
    what: "Network profiles from real users",
    state: "Planned",
    badge: "goal-open",
    means:
      "Profiles from field data, when there is some. Until then they're synthetic: fast, and 20 Mbit/s with 80 ms.",
  },
  {
    what: "Recorded tiles, replayed in virtual time",
    state: "Designed",
    badge: "goal-open",
    means:
      "A recording on this machine holds each response a scene needs, with no token in it. The engine replays it through a modeled link on a stepped clock, so correctness checks run faster than real time and give the same images on every run on one machine; performance measurements stay in real time. docs/design/virtual-time-runs.md has the design. Which streamed content a recording may hold waits on clearing, since those licenses don't allow mirroring as they stand.",
  },
];

const DYNO_COMMANDS: { command: string; what: string; state: string }[] = [
  {
    command: "status",
    what: "busy, waiting-for-quiet or quiet; who measures and for how long",
    state: "Built",
  },
  {
    command: "suite",
    what: "The catalog, runs, image checks, cold starts (and time to first pixel, stage by stage), reports, change points and comparisons",
    state: "Built",
  },
  {
    command: "lab",
    what: "The Lab's harnesses: spikes, benchmarks and parity suites, writing to bench/results",
    state: "Built",
  },
  {
    command: "measure",
    what: "Measurements a program starts and watches, asynchronously, by handle",
    state: "Built",
  },
  {
    command: "result, runs, show, pin",
    what: "The results store: list runs, show a run's verdict, keep a run from being pruned",
    state: "Built",
  },
  {
    command: "study, studies",
    what: "A question, its runs, its pre-stated criteria and its verdict",
    state: "Built",
  },
  {
    command: "data, storage",
    what: "Setup's datasets against what the code reads, and the stores outside the repository",
    state: "Built",
  },
  {
    command: "serve",
    what: "Dyno's and the handbook's servers, detached, one per worktree on a free port",
    state: "Built",
  },
  {
    command: "device, runner, store",
    what: "Other devices, a runner that takes measurements from a queue, and a shared results store",
    state: "Planned (CS-406 to CS-408)",
  },
];

const COMMANDS = `# Dyno's command line is the workspace package @cesium/dyno. Always give the scope:
# the bare name "dyno" on npm is an unrelated package.
npx @cesium/dyno --help

# Is the machine free? Start no heavy work while it says busy or waiting-for-quiet.
npx @cesium/dyno status

# The app, on a free port of your own (5190 is the owner's)
npx @cesium/dyno serve start dyno

# A measurement, queued until the machine is quiet; it returns a handle at once
npx @cesium/dyno measure start suite --changed --tier quick --caller <you>
npx @cesium/dyno measure status <handle>

# One scene in both engines, in the foreground, under the same run lock
npx @cesium/dyno suite run --scenes osm-philadelphia --engines 1.147.0,2.0 --tier quick

# Image checks, and change points. Each exits 1 when there's something to look at
npx @cesium/dyno suite images
npx @cesium/dyno suite alerts

# A run's verdict, never its measured values unless you add --values
npx @cesium/dyno result list
npx @cesium/dyno result show <run-id>

# The engine's own suites (the Lab's harnesses), against a commit so work can carry on
npx @cesium/dyno lab baseline alloc hitch --commit HEAD`;

export function Dyno() {
  const fullReps = data.catalog.tiers.find((t) => t.id === "full")?.reps ?? 3;
  return (
    <Page
      tab="dyno"
      title="Dyno"
      lede={
        <>
          Dyno is the workbench for measuring the engine, comparing it with 1.x,
          and exploring what each one does. It's a browser app and a command
          line, <C>npx @cesium/dyno</C>, over the same results, both local to
          your machine. It isn't part of the engine, and the performance figures
          in this handbook come from its runs or from the engine suites it
          starts, each cited by run ID.
        </>
      }
    >
      <Section title="What it's for">
        <p>
          It's for the engineers working on 2.0. Coding agents use it too,
          through its scripts. These are the questions it answers:
        </p>
        <div
          className="table-wrap"
          tabIndex={0}
          role="group"
          aria-label="Questions Dyno answers"
        >
          <table className="seams">
            <thead>
              <tr>
                <th scope="col">The question</th>
                <th scope="col">How Dyno answers it</th>
              </tr>
            </thead>
            <tbody>
              {QUESTIONS.map((row) => (
                <tr key={row.q}>
                  <th scope="row">{row.q}</th>
                  <td>{row.a}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="The command line">
        <p>
          Every command takes <C>--json</C>, prints one object, and never asks a
          question, so coding agents and scripts use it as people do. The exit
          code says what happened: 0 for success, 1 for a problem found or a
          failed run, 2 for a usage error, 3 for a command that is planned, and
          4 for a refusal because data is out of date, the machine is busy or a
          port is held.
        </p>
        <DataTable
          label="Dyno's commands"
          columns={[
            { head: "Command", cell: (r) => <C>{r.command}</C> },
            { head: "What it does", cell: (r) => r.what },
            { head: "State", cell: (r) => r.state },
          ]}
          rows={DYNO_COMMANDS}
        />
        <p>
          A measurement taken while tests or builds run measures them, so{" "}
          <C>dyno status</C> is the gate. A measurement that starts through{" "}
          <C>dyno measure</C> waits in a queue until the machine is quiet, and
          only one runs at a time. Measured values and machine details stay in
          the results store, outside the repository. <C>dyno result show</C>{" "}
          gives a run's verdict in words (pass, marginal or fail, how the main
          metric moved and which guardrails broke) and leaves the values out
          unless asked.
        </p>
        <p>
          A machine is quiet when four readings are under their bars: foreground
          CPU, background CPU and the GPU's busy share, with the load average
          where the CPU can't be split by priority. Each bar has a default and a
          setting that moves it. Every run records the bars it ran under, with
          where each came from (the default, or the setting). When any bar is
          above its default, the run is marked{" "}
          <em>measured on a busy machine</em> in its verdict: in the command
          line, in <C>dyno result show</C> and the stored result, and in Dyno's
          views and report, with the loosened bars named. Under the default
          bars, Dyno's own cold-start first-frame budget stops a run that is
          over it. Under loosened bars the same finding is recorded as a
          warning, and the run still measures and ends, and its verdict says it
          was measured on a busy machine.
        </p>
        <p>
          Runs that need a Cesium ion token get it when they start, in memory,
          and put it into each page as it loads. It is never written into a
          build, a report or a log. In a worktree whose env files don't set the
          token, a headless run reads the main checkout's, so a fresh one
          measures with no setup. Without a token, a run refuses the scenes that
          need one, by name.
        </p>
        <Written
          from="dyno --help, the commands under bench/suite/commands, bench/suite/busyMachine.mjs and bench/suite/headlessToken.mjs"
          on="2026-11-29"
        />
      </Section>

      <Section title="How the pieces fit">
        <Figure caption="Measured views read stored results. Live views run the engines in the page, which is why their timings don't compare.">
          <Board
            label="How Dyno's pieces fit together"
            lanes={[
              "What's measured",
              "What measures it",
              "What's stored",
              "Where you read it",
            ]}
            steps={PIECES}
            edges={[
              { from: "engines", to: "runner" },
              { from: "scenes", to: "images" },
              { from: "runner", to: "results" },
              { from: "images", to: "results" },
              { from: "results", to: "readers" },
            ]}
          />
        </Figure>
      </Section>

      <Section title="What a scene is">
        <p>
          Four things make a measurement. A <strong>dataset</strong> is one
          piece of content, with its license and hash. A <strong>scene</strong>{" "}
          places datasets on a globe with a camera path. A{" "}
          <strong>scenario</strong> says what happens: motion, cache state and
          how long to wait for it to settle. A <strong>setup</strong> is an
          engine's settings. A real scene from the catalog, and the scenario it
          usually runs:
        </p>
        <div className="dyno-pair">
          <CodeBlock
            language="json"
            code={JSON.stringify(data.catalog.example, null, 2)}
          />
          <CodeBlock
            language="json"
            code={JSON.stringify(data.catalog.exampleScenario, null, 2)}
          />
        </div>
        <p>
          So this run loads OSM Buildings on Cesium World Terrain with Bing
          imagery, orbits 180° at 1,500 m, over Philadelphia, for 15 s, from a
          cold cache, then waits up to 90 s to settle.
        </p>
        <div className="dyno-held">
          <div>
            <h3>Held the same in both engines</h3>
            <ul>
              <li>Content and camera path, as Earth-fixed poses</li>
              <li>
                A 1280 × 720 canvas, at pixel ratio{" "}
                {String(data.catalog.render.pixelRatio)}
              </li>
              <li>
                {String(data.catalog.render.msaaSamples)}× MSAA, with no FXAA,
                fog or outlines
              </li>
              <li>
                A fixed sun: elevation 40°, azimuth 150°, not the wall clock
              </li>
              <li>A screen-space error of 16 in each setup</li>
              <li>
                A fresh browser context, the same browser build and machine
              </li>
            </ul>
          </div>
          <div>
            <h3>Can't be, and how the page says so</h3>
            <ul>
              <li>
                HDR: 1.x tone-maps everything when it's on, so it's off for
                mostly unlit scenes. Mixed scenes can't match exactly.
              </li>
              <li>
                Live networks, for streamed content. Their conditions are
                recorded, so they're compared with care.
              </li>
              <li>
                What only 2.0 draws, such as this fleet of instances. That
                engine shows as not run, and with one engine there's no verdict.
              </li>
              <li>
                Each run records what the engine really used, such as its
                buffer, MSAA and HDR, and the report flags any difference.
              </li>
            </ul>
          </div>
        </div>
        <Written
          from={
            <>
              <C>bench/suite/catalog/public.json</C>, generated into this page,
              and the overall plan, sections 16.1 and 16.3
            </>
          }
          on="2026-11-08"
        />
      </Section>

      <Section title="The pick scenes">
        <p>
          Picking has its own instrument. Two catalog scenes, <C>pick-table</C>{" "}
          and <C>pick-city</C>, are synthetic tilesets made in the page from a
          seed, so they need no download and no token: a large feature table of
          60,000 small plates, each its own feature with a name and a kind, and
          a dense city of towers on podiums with about 18,000 features. The
          scenario <C>pick-orbit</C> settles the start view, then makes three
          sequences of picks before the usual orbit: 30 single picks on an idle
          view, 30 while the view renders every tick, and a hover of 60 picks
          along a path, one at a time as a picker follows a pointer. The orbit
          has no picks in it, so its GPU time is that of ticks without a pick.
        </p>
        <p>
          The metric is <C>pickMs</C>: a pick's time from its request to its
          answer, as the 50th percentile (<C>pickMs</C>) and the 95th (
          <C>pickMsP95</C>) over all three sequences. Each sequence's own are
          kept as <C>pickMs.idle</C>, <C>pickMs.rendering</C> and{" "}
          <C>pickMs.hover</C> (and the same with <C>P95</C>). A pick is answered
          by a tick, and the page asks for ticks at the display's rate, so the
          figures move in steps of about one tick: read a difference smaller
          than a tick with care. A run whose picks all found nothing fails
          instead of timing an empty view. The scorecard takes <C>pickMs</C> and{" "}
          <C>pickMsP95</C> as guardrails like any other metric, and Trends has a
          Picking section.
        </p>
        <CodeBlock
          language="shell"
          code={`# the pick tier runs the two scenes' pick-orbit scenario
npx @cesium/dyno measure start suite --tier pick --engines 2.0 \\
  --primary gpuP50 --guardrails pickMs,pickMsP95,cpuP50,settleMs \\
  --hypothesis "…"`}
        />
        <p>
          An engine variant sets the pick path before the engine is created:{" "}
          <C>2.0+tune.pick.window=true</C>. The setting is the switch of the
          pick window design (<C>docs/design/pick-query-service.md</C>, step
          4a). Until that switch exists in the engine the setting is accepted
          and recorded with the run, and changes nothing: both arms draw the
          full-screen ID target, today's path. The design note says what the
          arms are and what the comparison decides.
        </p>
        <Written
          from={
            <>
              <C>bench/suite/pickScene.ts</C>, <C>bench/suite/pickPlan.ts</C>{" "}
              and the catalog's pick scenes
            </>
          }
          on="2026-12-05"
        />
      </Section>

      <Section title="The space results live in">
        <p>
          A result is one point in a space. Dyno keeps its axes apart, so unlike
          things never get compared.
        </p>
        <p
          className="dyno-formula"
          aria-label="A result is a scene and scenario, times an engine, version and settings, times content and link, times environment, times repetition"
        >
          <span>Scene and scenario</span>
          <b aria-hidden="true">×</b>
          <span>Engine, version and settings</span>
          <b aria-hidden="true">×</b>
          <span>Content and link</span>
          <b aria-hidden="true">×</b>
          <span>Environment</span>
          <b aria-hidden="true">×</b>
          <span>Repetition</span>
        </p>
        <div
          className="table-wrap"
          tabIndex={0}
          role="group"
          aria-label="The axes of a result"
        >
          <table className="seams">
            <thead>
              <tr>
                <th scope="col">Axis</th>
                <th scope="col">What varies</th>
                <th scope="col">How it's kept apart</th>
                <th scope="col">How well it's sampled</th>
              </tr>
            </thead>
            <tbody>
              {axes(data.catalog.scenes, data.catalog.scenarios.length).map(
                (a) => (
                  <tr key={a.axis}>
                    <th scope="row">{a.axis}</th>
                    <td>{a.varies}</td>
                    <td>{a.kept}</td>
                    <td>
                      {a.thin ? (
                        <span className="api-badge api-changed">Thin</span>
                      ) : null}{" "}
                      {a.sampled}
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <p>
          It multiplies quickly. A full tier is {data.catalog.scenes} scenes × 2
          scenarios × 2 engines × {fullReps} repetitions, or{" "}
          {data.catalog.scenes * 2 * 2 * fullReps} runs. A terrain comparison of
          3 scenes, 3 engines and 3 repetitions once took 26.5 minutes. That's
          why tiers, areas, reuse and early stopping exist: most days run a
          small part of the space, chosen by what changed.
        </p>
        <p>
          <C>lod-matrix.mjs</C> is a separate, smaller grid for one question: is{" "}
          <C>Budgeted</C> better than <C>Stepwise</C>? It runs 5 pieces of
          content × a fast and a throttled link (20 Mbit/s, 80 ms) × 2 policies,
          and a cell passes when <C>Budgeted</C>'s FLIP is lower at equal or
          fewer bytes.
        </p>
        <h3>The environment, and what's recorded of it</h3>
        <p>
          The environment is a full axis of the space, but a browser sees little
          of it. Browsers hide hardware detail on purpose, to resist
          fingerprinting. <C>GPUAdapterInfo</C> gives a vendor, an architecture
          and a short description, with no driver version or bus details, and on
          some systems those are blank or generic.
        </p>
        <div className="dyno-control">
          <div>
            <h4>
              <span className="api-badge api-renamed">Built</span> Recorded with
              each run
            </h4>
            <ul>
              {ENV_RECORDED.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>
              <span className="api-badge api-changed">Gap</span> A browser could
              see, and isn't recorded
            </h4>
            <ul>
              {ENV_BROWSER.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>
              <span className="api-badge goal-open">Not built</span> Only the OS
              can provide
            </h4>
            <ul>
              {ENV_OS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p className="provenance">
              A dedicated runner would need a native collector for these.
            </p>
          </div>
        </div>
        <Note title="How results are kept apart">
          <p>
            Trends, Alerts and Compare key on the device, not on the GPU's
            description. A device is one computer, with a random ID and a short
            alias, and a series is one device and one configuration family. A
            browser, driver or OS version change stays on the same line and is
            marked on it ("browser 142 → 143"), a hardware change is marked, and
            switching between battery and AC doesn't start a new line. A
            different browser, power plan or set of flags is another series of
            the same device. Two devices never share a line, a control band or a
            pair: Compare refuses a timing verdict between them. Reusing stored
            runs is as strict: the same device, hardware and configuration.
          </p>
        </Note>
        <p>
          The link is the axis most exposed to the outside world, so{" "}
          <a
            href="#dyno-network"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById("dyno-network")?.scrollIntoView();
            }}
          >
            the network
          </a>{" "}
          has its own section under methods.
        </p>
        <h3>How each view slices it</h3>
        <div
          className="table-wrap"
          tabIndex={0}
          role="group"
          aria-label="How each view slices the space"
        >
          <table className="dyno-slices">
            <thead>
              <tr>
                <th scope="col">View</th>
                <th scope="col">Scene</th>
                <th scope="col">Engine and setup</th>
                <th scope="col">Device</th>
                <th scope="col">Runs and time</th>
              </tr>
            </thead>
            <tbody>
              {SLICES.map((row) => (
                <tr key={row.view}>
                  <th scope="row">{row.view}</th>
                  {row.cells.map((cell, i) => (
                    <td key={i}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          An alert's series is keyed by metric, scene, setup, device and
          configuration family, so a change on one device can't be read as a
          change on another. A change that moved two devices over one commit
          range is one alert naming both, and the Overview says whether the
          devices agree or are mixed, never an average. Trends hide invalid
          runs, and runs measured on battery, hot or on a busy machine, by
          default.
        </p>
        <Written
          from={
            <>
              <C>bench/suite/changepoints.mjs</C>, <C>series.mjs</C>,{" "}
              <C>trendsModel.ts</C>, <C>reuse.mjs</C> and{" "}
              <C>bench/lod-matrix.mjs</C>
            </>
          }
          on="2026-12-05"
        />
      </Section>

      <Section title="How it's used day to day">
        <ul>
          <li>
            <strong>Engineers</strong> run a quick tier while working and a
            standard one before a commit that changes performance. Then they
            read Compare or a report, and triage Alerts. A full tier runs at
            milestones and overnight.
          </li>
          <li>
            <strong>Agents</strong> use the same runs through scripts. Every
            option is a flag, results are JSON, and failed checks exit non-zero.
            A run can state beforehand what it means to move, and{" "}
            <C>BENCH_COMMIT</C> measures a commit while work carries on in the
            tree.
          </li>
        </ul>
      </Section>

      <Section title="Each view, by its job">
        <p>
          <strong>The screenshots are sample data from a laptop</strong>, there
          to show the views. They aren't baselines or performance claims.
          They're short runs on an Apple M2 of the one catalog scene cleared for
          redistribution, and since 1.x can't draw that scene, they compare two
          2.0 settings. Baseline runs on the RTX machine come later.
        </p>
        {GROUPS.map((group) => (
          <div className="dyno-group" key={group.title}>
            <h3>{group.title}</h3>
            {group.views.map((v) => (
              <article className="dyno-view" key={v.name}>
                <div className="dyno-view-text">
                  <h4>
                    {v.name}{" "}
                    <span
                      className={`api-badge ${v.partly ? "api-changed" : "api-renamed"}`}
                    >
                      {v.partly ? "Partly built" : "Built"}
                    </span>
                  </h4>
                  <p>{v.what}</p>
                  {v.partly ? (
                    <p>
                      <strong>Partly:</strong> {v.partly}
                    </p>
                  ) : null}
                  <dl>
                    <dt>Reach for it</dt>
                    <dd>{v.when}</dd>
                    <dt>Get there</dt>
                    <dd>{v.how}</dd>
                  </dl>
                </div>
                {v.shot ? <Shot {...v.shot} /> : null}
              </article>
            ))}
          </div>
        ))}
        <Written
          from={
            <>
              <C>bench/suite/views/</C>, <C>shell.tsx</C> and{" "}
              <C>bench/suite/DESIGN.md</C>
            </>
          }
          on="2026-11-08"
        />
      </Section>

      <Section title="The inspector and the debug tools">
        <p>
          The inspector is a widget, not part of the core, so an application can
          attach it to any engine. Its layout never depends on its values: every
          row, cell and table slot is always there, and shows a dash when empty.
          Numbers are tabular, in cells of fixed width, and a fixed explanation
          sits behind an info button. A test compares the skeleton of the page
          across states.
        </p>
        <ul>
          <li>
            <strong>Sections by subject.</strong> Series sit in the section they
            belong to. CPU time and GPU time are together in Frame, on one time
            axis with one crosshair.
          </li>
          <li>
            <strong>GPU time.</strong> A stacked chart and a pass table show
            every pass timed or grouped. Passes outside the frame's encoder
            (imagery, environment, atmosphere, points, curvilinear map fit, mip
            builds) share one timestamped interval per group. A frame has a span
            and a wall time, in milliseconds. The part with no timing is split
            in two: untimed time inside the frame, between two markers, and
            untimed time between frames. The in-frame part is real GPU work with
            no timestamp; the gap is idle time or other work. The between-frames
            part is reported only when the GPU was busy back to back.
          </li>
          <li>
            <strong>Geometry.</strong> Draws, whole triangles, points and
            segments, by kind, with rays cast per tick, the draws and triangles
            that occlusion culling hid, and a count of GPU calls, copies,
            created resources and mapAsync calls by label.
          </li>
          <li>
            <strong>Reading a moving chart.</strong> Hovering a chart freezes
            the display while data keeps recording, and a dot marks each hovered
            point. A click pins a moment to its tick, so it stays under the
            pointer as time moves. Pause and arrow keys step one tick at a time,
            from a ring of the last 300 ticks. There is no tooltip over a chart:
            each section has a readout in its header, and the detail sits beside
            the panel.
          </li>
          <li>
            <strong>The recorder.</strong> In development only, it writes one
            CSV row per tick (time, GPU, triangles, culling counts, streaming)
            to a file that a script can read while the page runs, and can save
            the final image of the view. Off, none of it is loaded. A time
            series shows what a snapshot misses.
          </li>
          <li>
            <strong>The dev handle.</strong> In development,{" "}
            <C>globalThis.__cesium</C> reaches the page's engines and tilesets
            from a console or a script. It isn't in builds.
          </li>
          <li>
            <strong>Debug views.</strong> <C>View.debug</C> colors the scene by
            tile level, tile, error, state or stretch, and{" "}
            <C>View.debugLegend()</C> says what the colors mean. See the Tile
            selection tab.
          </li>
        </ul>
        <Written
          from="the transform-graph plan, task 12, and the inspector rules in the design note docs/design/investigations-2026-11-13.md"
          on="2026-11-13"
        />
      </Section>

      <Section title="How it measures, and why to trust it">
        <ul>
          <li>
            <strong>Repeats.</strong> Engines alternate within each repetition,
            from a frozen production build and a fresh browser context, so drift
            spreads across them.
          </li>
          <li>
            <strong>A verdict before any number.</strong> A run is invalid if it
            failed or timed out, and valid with warnings if it throttled, the
            machine stayed busy, or the page reported errors. The reasons are
            listed.
          </li>
          <li>
            <strong>Statistics.</strong> Medians with bootstrap confidence
            intervals. A difference is reported only when the intervals
            separate. A scene stops early only when its primary metric lies
            wholly past the tolerance, after at least two repetitions. The plan
            notes that a bootstrap on so few repetitions is weak, and that a
            permutation bound would be sounder.
          </li>
          <li>
            <strong>Guardrails.</strong> A run can declare beforehand the metric
            it means to move and the ones that mustn't get worse. Its scorecard
            then passes, is marginal or fails. Image difference is a guardrail
            too, so a faster policy can't pass by drawing less.
          </li>
          <li>
            <strong>Change points.</strong> Alerts split a metric's series where
            its distribution changes, keep a split only if a permutation test
            finds it significant, and need it to be large enough to matter: 3%
            by default.
          </li>
          <li>
            <strong>Lineage.</strong> Each report records its command, commit,
            working-tree hash, catalog and dataset checksums, engine builds,
            plan and render settings. A result names a release by its version
            and a build by its branch or ref.
          </li>
        </ul>
        <h3>Controlling the machine</h3>
        <p>
          Conditions matter. One regression that seemed to reach 138 to 180 ms
          turned out to be the GPU's clock: software thermal slowdown had it
          well under half its top speed. So Dyno separates three things:
        </p>
        <div className="dyno-control">
          <div>
            <h4>
              <span className="api-badge api-renamed">Built</span> What it
              watches and detects
            </h4>
            <ul>
              {WATCHES.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p className="provenance">
              On other GPUs and systems, such as an Apple laptop, the GPU and
              CPU readings aren't available, so these checks can't fire.
            </p>
          </div>
          <div>
            <h4>
              <span className="api-badge api-changed">Limit</span> What it can't
              control from a browser
            </h4>
            <ul>
              {BROWSER_LIMITS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>
              <span className="api-badge goal-open">Not built</span> What needs
              a dedicated runner
            </h4>
            <ul>
              {RUNNER_NEEDS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p className="provenance">
              These need administrator rights and change the machine's settings,
              so a person applies them once per machine. No dedicated runner
              exists yet.
            </p>
          </div>
        </div>
        <h3 id="dyno-network">The network</h3>
        <p>
          Today, most results depend on a live server. The plan doesn't mean to
          leave it there.
        </p>
        <div
          className="table-wrap"
          tabIndex={0}
          role="group"
          aria-label="How runs get their tiles"
        >
          <table className="seams">
            <thead>
              <tr>
                <th scope="col">How tiles arrive</th>
                <th scope="col">State</th>
                <th scope="col">What it means</th>
              </tr>
            </thead>
            <tbody>
              {NETWORK.map((row) => (
                <tr key={row.what}>
                  <th scope="row">{row.what}</th>
                  <td>
                    <span className={`api-badge ${row.badge}`}>
                      {row.state}
                    </span>
                  </td>
                  <td>{row.means}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          <strong>The RTX baseline.</strong> It's planned on the RTX 3000 Ada
          laptop used so far. That's a development laptop, not a dedicated
          runner, and nothing documents pinned clocks on it, so it has the
          watching and flagging above and not the control. The{" "}
          <a href={docsHref("benchmarks")}>Benchmarks</a> tab has its commands
          and holds its place, with none recorded yet.
        </p>
        <Note title="What it can't tell you">
          <ul>
            <li>
              Anything from a scene's live view or the Viewer's timings against
              another engine. The live view's two engines share a GPU and main
              thread.
            </li>
            <li>
              How a machine it hasn't run on behaves, or what real users'
              networks do. It has a throttled link and live servers, not field
              data.
            </li>
            <li>
              Which of two different images is right. FLIP measures a
              difference, and 1.x isn't the reference for how light behaves or
              colors blend.
            </li>
            <li>
              1.x's GPU time where the browser doesn't expose its timer query.
              Frame time stands in.
            </li>
            <li>
              Anything about content outside its catalog, or about scenes an
              engine can't draw, which show as not run.
            </li>
          </ul>
        </Note>
        <Written
          from="the overall plan, sections 14, 16.2, 16.3, 16.9 and 16.10, and bench/run.mjs and telemetry.mjs"
          on="2026-11-08"
        />
      </Section>

      <Section title="How to run it">
        <CodeBlock language="shell" code={COMMANDS} />
        <ul>
          <li>
            <C>dyno suite</C> and <C>dyno measure</C> write a record and a
            summary per run. On a device enrolled with <C>dyno device enroll</C>
            , they go to the results store, <C>~/.cesium-bench/store</C>, or{" "}
            <C>store/</C> inside <C>BENCH_RESULTS</C> when that is set: each run
            under <C>runs/&lt;device ID&gt;/</C>, its screenshots and heatmaps
            in <C>blobs/</C>, named by an HMAC-SHA256 of their bytes under a
            naming key, so a file is stored once and its name says nothing
            without the key. A machine that isn't enrolled writes to{" "}
            <C>~/.cesium-bench/results</C>, or <C>BENCH_RESULTS</C>, as before.
            Dyno reads both, and never moves or rewrites an older file. A run
            file or screenshot reached through a symlink is served only when the
            link stays inside the results folder.
          </li>
          <li>
            Triage, notes, pins and image approvals were files rewritten in
            place. On an enrolled device each change is now an event, written
            once under the device's ID. What Dyno shows is the newest event for
            each alert or run, with the older ones kept as its history, so two
            devices' judgments merge without a conflict. A view saves only the
            alerts it changed, so a tab opened earlier can't undo triage made
            since in another tab or on another device; when that happens, the
            card says the triage wasn't saved and shows the newer one.
          </li>
          <li>
            Everything works on one machine: no remote is configured yet, and
            what a remote would receive waits in the store's outbox.{" "}
            <C>dyno storage status</C> shows the store by device, the outbox and
            the keyring's versions. The keyring, a content key and a naming key,
            is kept in Dyno's state folder with owner-only permissions, and no
            command prints it. Objects will be sealed before they leave the
            device: gzip for records, then AES-256-GCM from Node's own crypto,
            with the object's name and key version bound in, so a changed byte,
            a swapped name or a wrong key version is refused.
          </li>
          <li>
            <C>dyno lab</C> writes one JSON file per run to <C>bench/results</C>
            , which this handbook's Benchmarks tab reads. It holds{" "}
            {count(data.bench.runs)} runs on the machine that built this page.
            Each parity suite gives a verdict, and <C>dyno lab</C> exits 1 when
            one fails the design's limits or regresses against the last accepted
            run on the same renderer class. A file also records the build that
            made it: the commit, a dirty flag and the renderer. The older{" "}
            <C>node bench/run.mjs</C> and <C>node bench/suite/cli.mjs</C> still
            work and name the new command.
          </li>
          <li>
            <C>lod-matrix.mjs</C> runs the quality check across content and
            links, and writes to <C>~/.cesium-bench/lod</C>.
          </li>
          <li>
            Downloaded content and 1.x builds stay in stores outside the
            repository, checked by hash. Most catalog content is streamed and
            never mirrored.
          </li>
          <li>
            <strong>Keys reach a run when it starts, never in a build.</strong>{" "}
            A built page holds no ion token, no Google Maps key and no iTwin
            share key: the gallery build fails if one is in it, and Dyno's own
            benchmark build is searched for each and removed if it holds one. A
            headless command reads the two keys from the environment or{" "}
            <C>.env.local</C> in its own process, and the ion token from those,
            a token saved on this machine or the login Keychain. It keeps them
            in memory and writes them into the session storage of each page it
            opens, before the page's scripts run, on this machine's pages unless{" "}
            <C>--allow-remote-token</C>. Those pages read no key from anywhere
            else, whether a build or a development server serves them. In your
            own browser, a page reads a pasted key first, and the{" "}
            <C>.env.local</C> value only on the development server. What a run
            prints or writes has the keys hidden.
          </li>
        </ul>
        <Written
          from="bench/suite/storage/, docs/design/benchmark-devices-and-sharing.md (section 2), bench/suite/headlessToken.mjs, frozen.mjs and shareKeys.ts, and the build guard in scripts/vitePluginEnvSecrets.ts"
          on="2026-11-28"
        />
      </Section>
      <Section title="Where it could go">
        <p>
          Today Dyno is a workbench that one person runs on one machine. The
          plan's later stages would make it a performance management tool for a
          whole team: content tracked from its source, machines that run on
          their own, regressions found and traced without anyone asking. These
          are ideas and plans, with nothing dated.
        </p>
        <Figure caption="Solid cards are built. Dashed cards are in the plan and aren't built.">
          <Board
            label="From today's workbench to a performance management tool"
            lanes={["Content", "Running", "Knowing"]}
            steps={FUTURE}
            edges={[
              { from: "source", to: "store", vertical: true },
              { from: "store", to: "catalog", vertical: true },
              { from: "runners", to: "matrix", vertical: true },
              { from: "matrix", to: "cli", vertical: true },
              { from: "results", to: "alerts", vertical: true },
              { from: "alerts", to: "bisect", vertical: true },
              { from: "bisect", to: "reports", vertical: true },
            ]}
          />
        </Figure>
        <ul>
          <li>
            <strong>Managing assets.</strong> The plan calls this a proper asset
            store, for later and for v3. It doesn't use the term digital asset
            manager, and it says nothing beyond storage, a registry and dataset
            cards, so treat a fuller manager as a direction, not a decision.
          </li>
          <li>
            <strong>Tiling and tiler versions.</strong> Lineage (for later)
            records how a dataset was derived, and v3 adds the tiling half:
            source, then tiler, then tileset, then runtime. Results then depend
            on a tiler version as they do on an engine version.
          </li>
          <li>
            <strong>Automation.</strong> v2 plans dedicated machines, nightly
            and per-merge runs, automatic bisection with <C>BENCH_COMMIT</C>,
            traces on regressions and comments on pull requests. Change points
            and alerts are built, and wait for something to run them on a
            schedule.
          </li>
          <li>
            <strong>Exploring.</strong> Also planned: parallel coordinates and
            parameter importance over sweeps, and hardware scaling once several
            runner machines exist.
          </li>
          <li>
            <strong>Images.</strong> Planned or deferred: image checks in CI on
            a software rasterizer, baselines on real GPUs across runners, and
            checks saved from a scene's live view.
          </li>
          <li>
            <strong>A simulated network.</strong> Tiles from a local server with
            shaped links, so results don't lean on a live server. The network
            section above has what's built and what isn't.
          </li>
        </ul>
        <Written
          from="the overall plan, sections 16.2, 16.8, 16.9 and 16.10, and M5"
          on="2026-11-08"
        />
      </Section>
    </Page>
  );
}
