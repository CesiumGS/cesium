# Dyno design guide

How Dyno's views look, read and behave. Dyno is built on
[StrataKit](https://stratakit.bentley.com/) (Bentley's design system:
MUI themed by `@stratakit/mui`, plus `@stratakit/structures` and
`@stratakit/icons`). Follow StrataKit's own rules first
([usage skill](https://github.com/iTwin/stratakit/blob/main/skills/stratakit-usage/SKILL.md));
this guide adds Dyno's conventions. Record anything about StrataKit that
gets in the way in [STRATAKIT_FEEDBACK.md](STRATAKIT_FEEDBACK.md).

## Who it is for, and what they come to do

Engineers working on CesiumJS 2.0. Dyno answers questions about two
systems: the engine (2.0 measured against 1.x), and the work (the agent
system building it: the tracker now; agents, the merge queue, quotas
and ledgers as human-in-the-lead records them). They come to:

1. **Steer the work:** decisions waiting on the owner, what is ready, in
   progress and blocked, the roadmap and proposals (Work).
2. **See what needs a look in the engine:** where 2.0 stands against
   1.x and on each device (Overview), regressions to triage (Alerts),
   images to approve (Images), failing or flaky tests, open studies.
3. **Read results:** one run or two compared (Runs, a run's report,
   Compare), metrics over time (Trends), one scene's history (Scenes).
4. **Look at content live:** a scene in one or two engines (the top of its page),
   any content in one engine (Viewer), an example (Examples).
5. **Find things out:** a sweep (Analysis, until Studies replace it) or
   a focused check (Lab).
6. **Set up:** the first run, the ion token, the theme and shortcuts.

## Information architecture

The navigation rail (`NavigationRail` from `@stratakit/structures`)
follows those jobs: the work's group, then the engine's four, separated
by dividers, then a footer. The work stays first, apart from the
engine's pages, because the owner's decisions are the most pressing;
each side keeps its own landing page and count (Work's decisions,
Alerts' regressions).
The groups have names here, not on screen (the rail has no section
headings; see STRATAKIT_FEEDBACK.md). `rail.ts` holds the rail as data
and `test/dynoRail.test.ts` checks this table against it.

| Group        | Item            | Key | Route                        | What it is                                                                                                                                                                                    |
| ------------ | --------------- | --- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The work     | Work            | w   | `/work`                      | The tracker as a running system; your decisions                                                                                                                                               |
| Needs a look | Overview        | o   | `/overview`                  | The latest run's verdict, budgets, devices, to-dos                                                                                                                                            |
|              | Alerts          | a   | `/alerts`                    | Change points to triage (a count)                                                                                                                                                             |
|              | Images          | i   | `/images`                    | Image checks to review (a count)                                                                                                                                                              |
| Results      | Trends          | t   | `/trends`                    | Metrics run to run                                                                                                                                                                            |
|              | Runs            | r   | `/runs`, `/runs/$run`        | Every run; a run's report; pick two to compare                                                                                                                                                |
|              | Scenes          | s   | `/scenes`, `/scenes/$scene`  | The catalog; a scene's results, and the scene live                                                                                                                                            |
| Look         | Viewer          | v   | `/viewer`                    | Any content in one engine at a time, to debug                                                                                                                                                 |
|              | Examples        | x   | `/examples`, `/examples/$id` | What 2.0 is for, one feature or use case each                                                                                                                                                 |
| Experiment   | Analysis        | n   | `/analysis`                  | Sweeps; Studies replace it (CS-405)                                                                                                                                                           |
|              | Lab             | l   | `/lab`, `/lab/$id`           | Parity checks, microbenchmarks, spikes                                                                                                                                                        |
| Read         | Docs            | d   | `/docs`, `/docs/<tab>/…`     | The engine handbook: its tabs, and an export to one page                                                                                                                                      |
| Footer       | Getting started |     | `/start`                     | Setup checks and a first run                                                                                                                                                                  |
|              | ion token       |     | (popover)                    | The Cesium ion token every view uses; what's in use. A remembered token is also saved on this machine for headless runs (`ionTokenStore.mjs`); the popover says which token headless runs use |
|              | Settings        |     | (menu)                       | Theme and keyboard shortcuts                                                                                                                                                                  |

- **Coming:** Tests (`u`) joins "Needs a look", and Studies (`y`)
  replaces Analysis.
- **Off the rail:** Compare (`/compare`) is reached from Runs (select
  two runs), from an alert, or a link, and highlights Runs. A page under
  a rail item (a run's report, a scene, an example, a Lab page)
  highlights its item. `/` opens the Overview.
- **Moved:** Machines is a section of the Overview, now named Devices
  (`/overview#devices`; `#machines` and old `/analysis?tab=machines` links
  land there). The Explorer is now the top
  of each scene's page (below).
- **On a phone** (600 px and narrower) the rail starts folded, opens
  over the page, and folds after a pick.

Words that mean one thing each: **run** (one invocation of the suite),
**scene** (catalog content with a camera path), **engine** (1.x, any
CesiumJS 1 build, or 2.0), **setup** (an engine's settings without a
build, e.g. `2.0+stepwise`), **check** (one image check), **Lab page**.
Engines are always named through `engineLabel` (engines.mjs), never by
raw id: a release by its version ("1.146.0"), a build by engine and
branch or ref ("2.0 · main", "2.0 · cesium-2.0-webgpu-poc · stepwise
selection"). Never "lap", "tab" (for a view), "experiment" (on
screen; it names a rail group here only), "workspace", "1.x@1.146.0".

The Dyno harness (project CS-389) adds, one meaning each: **study**,
**question**, **hypothesis**, **expectations**, **evidence**;
**verdict**, for studies only (supported, refuted, inconclusive);
**result**, a run's scorecard (pass, marginal, fail); **validity**
(valid, warning, invalid); **purpose**, **baseline run**, **development
run**, **item** (`CS-<n>`, a work item in the tracker); **sweep**,
**axis**, **point**, **reference**, **setting**, **configuration**;
**series**, **machine**, **runner**, **device**, **hub**, **recording**.
Never "baseline" alone: say "baseline run", "baseline and candidate" or
"approved image". Pages that still call a run's result its verdict
change as the harness's pages land.

## Devices in the Results views (CS-738)

A device is one computer that runs measurements (its alias and class are what
a page shows; docs/design/benchmark-devices-and-sharing.md has the design).
The Results views never put two devices in one line, one pair or one average.
`series.mjs` holds the rules, shared with the command line, so the pages and
`dyno analysis` agree.

- **A series** is one device and one configuration family (`device.id`,
  `seriesKey`), for one scene, scenario and setup. A browser, driver or OS
  version change stays on the line and is marked on it ("browser 142 → 143");
  a hardware change is marked too ("hardware changed (memoryGiB)"); a switch
  of power source is neither. A different browser, mode, power plan or set of
  flags is another series of the same device, named by what differs. A run
  from before devices has no device record: it reads under its machine alias,
  else its GPU, and its series has no configuration family.
- **Trends** draws every device's candidate over baseline on one chart, one
  line each (a ratio has no unit, so the axis is shared), and gives every
  absolute value (a time, bytes) one panel and one axis per series. Control
  bands and run rules are per series. Notes (`annotations.json`) can name a
  `device` and then appear only on its series.
- **The timing health bar** reads the state before the run: on battery, a
  thermal state other than nominal, or measured on a busy machine. Trends
  hide the runs that fail it by default (a switch in the run list's filters
  shows them), and the run list says why each fails. A run that recorded
  nothing it could fail passes.
- **Facets:** Trends, Runs, Scenes and Compare filter by device, hardware
  class and configuration (OS, browser, browser mode, power plan, flags).
  A facet with one value isn't shown. Trends and Runs start on every
  device; a scene's page starts on the device of its newest run, with "All
  devices" one choice away, which draws one line each. A scene's best
  results are a column per device, and the catalog cards show the newest
  run's device, named.
- **Alerts** find change points per series. One change over one commit
  range is one alert, across scenes, and across devices when their ranges
  overlap in time (two devices rarely measure the same commit). The card
  names where it shows: "on laptop-a and desktop-b (2 of 3 devices; not on
  laptop-c)", with a chart per device. An alert's id names its series; a
  series from before devices keeps its older id (which ends in the GPU, with
  the alias too where two or more aliases share that GPU). A series from
  device records has the device and family in its id instead of the GPU, so
  alert IDs changed for it. Each alert also carries `legacyId`, the id it had
  before devices; triage saved under either applies (the new id first), and
  new triage is saved under the new id (`triageOf`, in changepoints.mjs,
  shared by Alerts, the Overview and the shell's count).
- **Compare** refuses a timing verdict between runs of two devices, names
  both and offers each device's own two latest runs. Its default pair is the
  two latest runs of one device. Between two runs of one device it names what
  changed under them (a version, the hardware).
- **The Overview** says what the devices say together, one line per headline
  metric: "1.2× to 1.4× faster on all 3 devices", or "Mixed: faster on
  laptop-a and desktop-b, slower on laptop-c". It gives each device's own
  range and never a figure averaged across them. The tiles, "Compare with
  previous run" and the previous-run line use the latest run and the run
  before it on the same device. Devices (it was Machines) lists each
  device's latest run and its own changes. Its last sync, budget share and
  whether it was removed come with the sync and retention items (CS-735
  and CS-736), which this page doesn't have yet.
- **The handbook build** refuses a page that holds a device ID, a hardware
  object or a configuration (`deviceGuard.mjs`, called from
  `handbook/vite.config.ts`), and any key or ID this machine's results hold.
  The alias and the class may appear.

## The Overview's per-frame table (CS-1152)

Below the headline tiles, "Per frame, both engines" shows the numbers the
tiles' ratios come from: CPU per frame, GPU per frame and the frame
interval p95, baseline and candidate side by side, in milliseconds, for
one orbit of the latest run that measured both engines in an orbit (it
names the run, since a startup-only run, or one of scenes only 2.0
draws, can be newer). Columns name the engines "1.x"
and "2.0", with the builds in a line below. A scenario menu, on its own
row above the table, picks the orbit; it opens
on the GPU-paced one, whose frame interval is a frame's whole cost for
both engines, and remembers the viewer's pick. Under the table, a short
list says how each number is measured and what the frame interval means
in the orbit shown (FRAME_TIMING.md). "Frame interval", never "frame
time", wherever Dyno names `frameP95`. On a narrow screen the table
scrolls in its own box, which takes keyboard focus.

## A scene's page

One page per scene (`/scenes/$scene`), top to bottom: the scene live in
one or two engines side by side (the former Explorer), its content and
licenses, then its measured results (best results, history, changes,
requests, filmstrip). The live view's engines and place on the camera
path are in the page's search, so a report links to a moment. It loads
with the page; the engines share one GPU and main thread, so its
timings don't compare, and it says so.

## The Work board

The tracker (`work`) as a running system, for the owner
first and then anyone choosing what moves next. Its shape comes from the
first principles in human-in-the-lead's systems-thinking notes, not from
a team's lifecycle columns: work is stocks and flows; the owner's
attention is the constraint; a distinction earns its place only if
someone acts on it. It reads, never writes: a change to an item is a
change to its file. The tracker follows human-in-the-lead's format:
milestones named by their outcome, each with an `outcome` sentence,
"Done when" clauses and a check.

- **It reads one API.** `/work-api/query.json` and
  `/work-api/item/CS-<n>.json` on the dev server, built by
  `scripts/workBoard.mjs`, the only adapter between the page and
  human-in-the-lead's read API (`hitld work query --json`, version 3, and
  `hitld work claims`, `check` and `show`). The page checks the version and
  says so when hitld is missing or answers in another. The state history
  behind Flow is the one read from git, since the read API has none yet.
- **Its read times are measured through `dyno measure start workapi`
  (CS-1193).** `bench/suite/workApiRun.mjs` times the two endpoints
  (`query.json` and `count.json`) on this repository's live tracker and on
  copies of it, cold on a fresh dev server and warm (CS-704). It runs as
  the measurement kind `workapi`, which is `dyno suite workapi`: the
  measurement waits for a quiet machine and queues behind other
  measurements, the command takes the benchmark run lock like `suite run`,
  `images`, `coldstart` and `tests` (so two runs never time each other),
  and the completion record in `events.jsonl` carries the run's id. The
  command (`commands/workapi.mjs`) builds the script's arguments from its
  options (`--configs`, `--cold`, `--warm`, `--note`, `--tag`, `--keep`),
  runs it under the lock and reads the run id from the script's last `run
<stamp>` line. The script still writes its own result files (scene
  `work-board-read`, `requestMs` per request) to `BENCH_RESULTS`, so a
  direct `node bench/suite/workApiRun.mjs` still works, but it takes no
  lock and doesn't wait for quiet: a measurement goes through the kind.
- **No long outcomes, and nothing dropped.** The owner retired long
  outcomes (milestones with no parent) on 2026-11-17
  (`docs/decisions/2026-11-17-release-plan-and-parity.md`): human-in-the-lead's
  next release has plain milestones only, and CS-1 to CS-7, CS-436 and
  CS-525 are dropped. So the page no longer groups by them: the roadmap's
  Long outcomes view, the scope's long-outcome lines and "No long outcome"
  group, and the project pane's long outcome are gone, with the code that
  grouped by them (CS-684). Grouping by work that won't happen made "No
  long outcome" the biggest group and hid the projects' real order. The
  page reads the snapshot without dropped milestones (`withoutDropped` in
  `work.ts`), so none is in a roadmap, a lane, the scope or a count. The
  adapter still passes on what hitld's read API reports about them; the
  page reads none of it.
- **Scope, search and views.** At the top, a labeled Scope button names
  the scope (all work, a project, a milestone) and opens
  the picker; the lines above the scope follow it, to go back up, with a
  button back to all work. A Search field sits beside it; both narrow
  every view. Below them, the views are tabs, whose rule runs into the
  view they choose; the roadmap's own views are a second, quieter row
  under it (below, "The view shell"). An item or a list
  opens in a pane on the right (`?item=CS-<n>`, `?list=…`), beside the
  view when the window is wide enough and over it when not.
- **Kinds (CS-573).** The board shows six kinds of entity, and each has
  one encoding, a glyph and a color, drawn the same way in every view
  (Your move, Roadmap, Proposals, Flow, the lists) and in
  the pane:

  | Kind      | Glyph                   | Color (light, dark) |
  | --------- | ----------------------- | ------------------- |
  | Project   | clipboard (its plan)    | indigo              |
  | Milestone | diamond (the roadmap's) | teal                |
  | Work item | ring                    | gray                |
  | Decision  | fork                    | magenta             |
  | External  | arrow leaving a box     | bronze              |
  | Release   | flag                    | olive green         |

  The kinds are one definition in `work.ts` (`ENTITY_KINDS`,
  `ENTITY_KIND_NAMES`, `kindsOf`; a release is a work item with a
  `release` version), drawn by `KindMark` (the glyph), `KindId` (an ID
  with its mark, how every ID on the page is drawn), `KindTag` (the kind
  named, the pane's head) and `KindLegend` in `views/Work.tsx`, with the
  colors as `--kind-*` in `work.css`. Later views reuse these, never their
  own marks. A legend of all six opens from the Key at the end of the
  views' tab row, on every view (CS-744: beside the tabs it wrapped
  under them at some widths, and the row changed height).
  - **Kind and stage stay apart by channel.** Both use color, so each
    keeps to its own mark: a kind's color is only ever ink, the stroke of
    its glyph and its name in the pane's tag, never a filled area; a
    stage's color is only ever a fill (bars, swatches, Flow's bands),
    never a glyph. A dependency row shows both side by side: the stage's
    filled square, then the kind's outlined glyph.
  - **The glyph carries the kind alone.** The six shapes stay apart at
    12 px and in grayscale, for readers who can't tell the colors apart;
    the color only repeats the shape. Each color is at least 4.5:1 on the
    page and on the roadmap's cards in its mode (5.6:1 or more, checked
    2026-11-18), so the kind's name in its color reads as text.
  - **What holds a milestone up** on the roadmap, the owner's decisions
    and outside waits, are outlined badges with their kind's glyph and
    count, in the kind's color.
  - **Proposed is a third channel (CS-563): a dashed gray outline.** On
    the roadmap a dashed outline means proposed (not committed yet) and
    nothing else, apart from a kind's ink and a stage's fill. A proposed
    milestone is hollow, outlined 2 px dashed in `--proposed-outline` (a
    gray at least 3:1 on the page in each mode), and its bar is one gray
    stretch in the Proposed stage's fill whatever its items' stages, so
    it can't be read as committed work; its counts stay in its words,
    its tip and its pane. A proposed release's flag is dashed the same
    way. Its name says "Proposed" to screen readers. So the dashes stay
    unambiguous, nothing else on the roadmap is outlined dashed: a loop
    is a double outline, a project's work in no milestone is a slim
    solid tray, and a release with no place yet is dotted. Lines keep
    their dashes (a flag's pole, a wait the milestone names itself,
    tick marks): a dashed line is not an outline.

- **The pane (CS-573).** Any entity opens in it (`?item=CS-<n>` for an
  item, a milestone or a project; a milestone chosen on the roadmap opens
  as `?list=ms:CS-<n>`, the same pane), and it says first what you are
  looking at, before any body text:
  1. **What it is:** the kind's tag (glyph and name, outlined in its
     color) and the ID, then the title, then the state (the tracker's
     status and what it means now: Ready, Blocked, Owner decides, Check
     due, To shape), then where it sits: its project, its milestones, the
     version it makes (a release) and the releases it gates (directly or
     through its milestones). Each of these opens in the pane; a
     project's pane has the button that scopes the board to it.
  2. Then the same sections in the same order for every kind, each under
     a label set apart from the headings in the file's text, leaving out
     what a kind doesn't have, never showing a field empty:
     **The decision** (a decision's question, options and answer, its
     file's text, first), **Outcome** (a milestone's outcome and its
     done-when clauses), **Progress** (a milestone's constraints, a
     project's items, a release's milestones and items, by stage and in
     words), **Details** (who claims it, the decider, the party waited
     on, the check, what shaping owes, the plan, dates, the reason),
     **Waits on** and **Unblocks** (items as trees; a milestone's order,
     the milestones it waits on and its longest chain), **Constraints**
     (a milestone's items, by clause), and **Full text** (the file's
     text, for every kind but a decision, whose text came first).
  3. The file's path, with Copy path and Open in editor, at the foot.
- **HITLd's names.** Statuses are the tracker's (Proposed, Planned, In
  progress, Done, Dropped); a Planned item with a need not Done is
  Blocked, and one with every need Done is Ready, as HITLd derives them.
  A milestone shows its items' progress, "N in progress, N of M done",
  not a state of its own: HITLd's milestones are Proposed, Planned, Done
  or Dropped.
- **Each figure once.** A number belongs to the view whose question it
  answers; another view links there rather than repeating it.
- **Four views, one question each,** and the roadmap's own views
  under it (below, "The view shell"):
  - **Your move** (the default): what waits on the owner, then what
    moves without them, each section led by its number, the most
    waited-on first. Its layout is CS-753's, below ("Your move").
  - **In progress** (Your move's second level) and **Merges** (its
    first) read the live run, not just the item files: the run and the
    orchestrator holding its lease (`hitld run status`); in progress,
    every dispatch in flight (`hitld ledger in-flight`) and every other
    open claim (`hitld work claims`), each with who holds it, its
    branch, and its age from the dispatch's start or the claim commit,
    never from the stage history's day buckets; and, as Merges, every
    item done on a local branch and not on the main branch (git), with
    its branch and where the merge queue has it: held for the owner's
    yes (hitld's `refs/hitld/merge-held`),
    checked by hand on a `-merge-check` branch, in hitld's queue or
    turned down by it (the ledger's `verified` and `merged` events,
    folded as hitld folds them), or not in the queue. Each figure
    names its source and when it was read (the dev server reads them
    at most every 30 s). A claim on a branch the main branch has moved
    past is stale: it is left out and named in a note. A claim with no
    dispatch in flight (a session set up outside hitld dispatch, as in
    run 2026-11-18-2) shows as a claim, and a note says so. When a
    source can't be read, a warning names it and when it was tried, and
    nothing reads as "Nothing is in progress"; an empty or missing
    ledger counts as unread, since hitld answers a missing store as if
    no run had ever started. Read-only: the board runs only hitld's
    reading commands. No machine's name reaches the page.
    How they change is Flow's. The rail's count is the owner's, and it
    is the only count outside the view.
  - **The roadmap's three views (CS-692; the owner, 2026-11-18).** The
    owner asked to step back and present "what is getting built when and
    what the dependencies are and what milestones are going into what
    releases" from first principles. The roadmap answered three
    questions, one view each: **Plan**, when things get built (the Order
    view since CS-749); **Dependencies**, why something waits and what
    it unblocks (the Path view since CS-746); and **Projects**, how
    ready each project is for each release (Projects as bets since
    CS-748). CS-775 retired the older three ("The retired older views"
    below). Their five principles still hold for every roadmap view:
    - Position carries the question being asked. Across is sequence,
      never dependency depth, because a position always reads as an
      order. Depth, where it is shown, is labeled "earliest possible
      start" and counted in waves, never steps.
    - One view per question: when (Order), why (Path), how ready
      (Projects).
    - Overview by aggregation, not by shrinking: release, then
      milestone, then item, opened rather than zoomed out until
      unreadable.
    - Direct labels on the marks; at most one key line, the rest in a
      "?" popover and tooltips.
    - Dependencies on demand for the thing chosen, not every edge at
      once.

    The views share the encodings the page already has: stage only as a
    fill, kind only as ink on a glyph or a name (CS-573), proposed only
    as a dashed outline (CS-563), and the release bands (CS-685) as the
    grouping. The words "critical path" are gone from the page: a
    release's finish is set by the chain that ends last, or by the
    amount of work, and the page says which.

  - **Plan (CS-692)** became the **Order view (CS-749)**, below. It
    sequenced the work for an executor-slot count the owner set
    (`&slots=`); the owner found that a setting the run's own history
    should answer, since concurrency varies through a project, and the
    legend unlabeled, the intro text unhelpful and the bars' hover and
    tooltip in conflict. Its slot control, zoomable plot, release
    markers and "Releases and the milestones they need" panel went with
    it. `planOf` in `work.ts` stays: the Order view and the hover card
    sequence with it. The route stopped reading `&slots=` (CS-775).
  - **Earliest possible start** (the depth layering): each open
    milestone in the first wave it could start, in project lanes. It
    lived only in the Dependencies view's whole structure (CS-694, as
    its waves grid) and went with that view (CS-775; "The retired older
    views" below). The milestone map and list that showed it before, with
    their legend block, flags, release-band arrangement, zoom and
    long hover cards (CS-683, CS-685), were taken off the page with it
    (the owner, 2026-11-19: the old map's legend and hover must not come
    along), and the fewest crossings layout and its d3-dag layering went
    too (the owner, dropping CS-691 on 2026-11-18). `milestoneMapOf`
    and the other map helpers in `work.ts` went too (CS-703), with their
    tests. The roadmap is committed work by default;
    the shared Proposed switch in the roadmap's view row (CS-563, a real
    switch since CS-744, `&proposed=show`, off when absent, the count of
    proposed milestones in its tip) adds the proposed milestones and
    release items to every view that can include them, outlined dashed.
  - **Release bands (CS-685).** The owner's rule: a release needs whole
    milestones, and every open item a milestone it needs pulls in,
    directly or through other items, belongs to a milestone the same
    release needs, or to no milestone. A release needs what the releases
    before it need too. `releaseClosuresOf` in `work.ts` checks it for
    each open release in ladder order (each after the releases it needs).
    A break is fixed in the tracker, by moving the item or splitting its
    milestone, never explained away on screen, so the roadmap shows each
    as a problem to fix: the Health view's release crossings (CS-745)
    name each one with its fix. (The Plan view's "Releases and the
    milestones they need" panel did, until it went with the Plan view,
    CS-749.) Each open milestone sits in the band of the earliest
    release that needs it ("a release is just a special milestone"),
    and the Order view takes a release's work by band.
  - **The roadmap's canvas (CS-683)**, `ZoomCanvas`, held the Plan's
    plot and went with it (CS-749); `fitZoom`, the zoom levels and the
    other zoom helpers in `work.ts` went later (CS-703).
  - **Proposals (CS-688)** laid proposals out by stage (to discuss,
    being shaped, ready for your yes, later). The Proposals view
    (CS-750, below) took its tab and groups them by why each is
    proposed; CS-688's card and its stages left `Work.tsx` with CS-753.
    `proposalsOf` and `proposalHeaderOf` in `work.ts` stay: CS-750's
    model is built on them.
  - **No milestone** (CS-562) is gone (CS-744; the owner, 2026-11-20:
    "what value is this tab adding? shouldn't this be stuff on your
    move if it actually requires my attention?"). Of its 80 entries
    that day, 58 were proposals (the Proposals view's, CS-750), 9
    decisions and 6 outside waits (they gate items and need no
    milestone), and 7 planned work items, the only real orphans: the
    Health view (CS-745) lists those. `noMilestoneOf` stays in
    `work.ts`, tested, for it. An old `?view=no-milestone` link opens
    Your move.
  - **Flow**: the stages (proposed, blocked, ready, in progress, done)
    as a band per stage, day by day since the history begins (replayed
    from the items' committed status changes); a band that widens is a
    queue growing, and hovering reads a day in the shared hover card
    (below, "The Flow chart's card"). Then the measures,
    each with its pair: the measure that must not get worse when this
    one is pushed.
- **From HITLd's records:** the merge queue, the quotas, the
  controllers' steps and the tokens per item and milestone are the
  Agents view's (below, "The Agents view", CS-517). Verification is
  still later; the page says so in one line rather than showing empty
  sections.
- **Staying current:** the dev server tells open pages when an item file
  changes; pages also read when the window comes to the front and every
  minute (claims elsewhere are scanned at most every 30 s, the history
  once per commit).

### The view shell (CS-744)

The tab shell the owner's views mount into (milestone CS-751: what
needs me, what's on track, what's wrong). Its job is that adding a view
is cheap and clashes with nothing, and that the tabs never move.

- **Two rows.** The page's views are the first tab row (`view=`):
  Your move, Roadmap, Proposals, Flow, and any mounted page view. The
  Roadmap tab has its own row under it (`roadmap=`): its views as tabs,
  and the shared **Proposed switch**. The
  roadmap opens on its first view, the Release view.
- **How a view mounts.** A view is one file,
  `bench/suite/views/work<Name>.tsx` (and its `work<Name>.css`), that
  exports `workView: WorkViewDef`:

  ```ts
  export const workView: WorkViewDef = {
    id: "health", // its URL value, a lowercase slug
    label: "Health", // its tab: one or two words
    question: "What is wrong in the work graph", // the tab's tip
    place: "page", // "page", "roadmap" or "older"
    order: 30, // its place in the row, lower first
    proposals: false, // the Proposed switch applies to it
    replaces: [], // views it retires, by ID
    Component: HealthView, // (props: WorkViewProps) => ReactNode
  };
  ```

  `Work.tsx` finds every such file with `import.meta.glob("./work*.tsx")`
  and places it with `mountViews` (`bench/suite/workModel.ts`). Nothing
  else changes: no table to edit, so views built in parallel never
  conflict. A mounted view with a built-in view's ID takes its place
  (CS-750's Proposals view takes `id: "proposals"`); `replaces` retires
  others. CS-749's Order view and CS-748's Projects view keep the IDs
  of the views they replace (`"plan"`, `"projects"`), so old links open
  them. A doubled ID or one that isn't a slug is left out and logged.
  Built-in orders: page Your move 10, Roadmap 20; roadmap Release 10;
  Mounted: page Health 30, What
  changed 40, Proposals 60 (CS-750 keeps the ID `"proposals"`), Flow 70
  (CS-752 keeps the ID `"flow"`), Agents 80 (CS-517); roadmap Path 20,
  Projects 30, Order 40. The route
  takes any slug for `view=` and `roadmap=`, and the shell shows the
  first view when the slug names none it has.

- **What the shell gives a view** (`WorkViewProps` in `Work.tsx`): the
  snapshot and the work in flight; the scope (`items`, `scoped`,
  `msInScope`); the search and `set` to change it; the Proposed switch's
  state (`proposals`); the release picked (`release`, alpha.1 by
  default, from `releases` in ladder order, and `onRelease`); the
  selection (`selected`, the item or milestone open in the pane;
  `openItem`, `openList`); and `hasView`/`goView` to link to another
  view only once it has landed. Parts to reuse, exported from
  `Work.tsx`: `ItemRef` (an ID with its kind's mark and short title, a
  link that opens the pane, with the hover card: how every ID is
  shown), `ReleasePicker`, `ProposedSwitch`, `ReservedText`, `KindId`
  and `KindMark`. The hover card comes from the page's
  `WorkCardProvider`; a view needs nothing to get it.
- **What a view must not touch.** The rows, the pane, the scope and the
  Key are the shell's. A view draws inside its panel only: no second
  Proposed switch on the roadmap, no tabs of its own in the rows, no
  edits to `Work.tsx`'s layout, and its search fields only through
  `set`. A view's CSS uses its own class prefix (`work-<name>-`), and
  before removing any rule in `work.css`, grep the class across
  `bench/suite`.
- **No movement.** Each row is one line at every width: tabs that don't
  fit scroll sideways under the edge fade, with no scroll buttons to
  come and go, and what sits beside them keeps its width. The
  switch's state words share one cell
  (`ReservedText`), so "shown" and "hidden" take the same room. Narrow
  (under 560 px of view), tabs pad less, the Key keeps only its marks,
  and the switch takes its own line under the roadmap's tabs, the same
  for every view at that width. Checked at 380, 768, 1024 and 1440 px
  across every view: neither row changes height and no tab moves.
- **The Proposed switch** is a real switch (role `switch`), its state
  in words beside it ("shown", "hidden"; "n/a" and disabled on a view
  that shows committed work only), and one per page. Reduced motion
  turns off its slide and the tab indicators'.

### Your move (CS-753)

The page's first tab, built into `Work.tsx` (`id: "move"`). The owner:
"the layout for your move is getting cluttered again, too much tiny
text, bad layout, etc. give it some tlc". hitld's design asks the same:
each section leads with its number, the most waited-on first, each entry
with its age.

- **Story.** The owner opens Work and asks "what needs me?". The answer
  leads: the number in each section, then the few entries that hold up
  the most, each with the one thing to do about it. A leadership team
  above the project can read the same numbers to see where the owner's
  attention goes. When nothing waits, one line says so.
- **Audience.** The owner first; the chief of staff and the
  orchestrator, who act on the answers. Nothing is applied from the
  page.
- **Two levels.** "Waiting on you": Decisions, Merges, Health
  exceptions (the Health view's that need the owner, CS-745's
  `healthForOwner`), Proposals for you, then Outside waits. "Moving
  without you", a level down and drawn quieter (outlined, not raised,
  smaller numbers): In progress, the live run (CS-547), and Ready to
  start. Wide (a view of 960 px or more), the two levels sit side by
  side, the first wider; narrow, they stack, the first on top.
- **A section** leads with its number (large, tabular; attention-colored
  in the first level when not zero), its name and one line on it: the
  oldest decision's age, how many merges wait for your yes, how many
  parties the outside waits are on. Then its top five entries, ranked,
  and the rest under "and N more", which unfolds in place ("Show fewer"
  folds it; the words share one reserved cell). An empty section is one
  line: its number, its name and why it is empty ("No finished work
  waits to merge."). A fully clear first level is one line too:
  "Nothing waits on you: no decision, merge, health exception, outside
  wait or proposal."
- **Ranking.** By what an entry holds up: the open items behind it,
  directly or through others (`unblocksOf`); for an exception, the open
  items it involves (a milestone through its open constraints) and
  everything behind them, each counted once (`holdsUpOf`). A merge that
  waits for the owner's yes (hitld's merge-held ref) comes first. Ties
  go to the oldest, then the lower ID. There is no score and no
  priority label.
- **Ages.** A decision, an outside wait or ready work from when it
  entered its stage (the board's state history); a merge from its
  close; an exception from when its item at fault entered its stage,
  else the latest such change among what it involves, else "–" with a
  tip saying the tracker can't tell; in progress from its dispatch or
  claim commit. Words, never dates: "40 minutes", "5 hours", "7 days".
  Each age's tip says what it counts from.
- **An entry** is one row: a toggle for its drawer, its ID and title
  (`ItemRef`, up to two lines, the whole title in its hover card), what
  it holds up ("holds up 3"), its age, and its one action, a button of
  one width: Decide (opens the decision's question and options in the
  pane), Review (a merge, in the pane), Fix (the Health view, with the
  exception's entity chosen), Follow up (an outside wait, in the pane).
  In progress and Ready rows have no action. Narrow (a section under
  520 px), the numbers and the action go on a second line under the
  title.
- **The drawer** holds the secondary detail, at the same size: what
  waits on it directly (up to five, with their titles) and its project;
  a merge's branch, when it closed and where the queue has it; an
  exception's kind, what is wrong, its fix and its command; an outside
  wait's party; who holds work in progress and where. Detail goes in
  the drawer, never into smaller type.
- **Proposals for you** counts proposals in CS-750's groups (needed by
  committed work, waiting on a decision or study, new, deferred; the
  needed line has the attention rule when not empty), says how many have
  no header yet (the chief of staff's to write, so not counted), and
  links to the Proposals view (`#/work?view=proposals`), where each
  one's call is in words.
- **Type.** Every text is at least the page's base size (body-md,
  14 px), IDs included. Numbers are tabular.
- **No movement.** Each row's columns have fixed widths (the title takes
  the rest), the action buttons one width, nothing bolds on hover or
  focus, and a chosen row is tinted. Nothing animates: the drawers and
  folds open at once, so reduced motion changes nothing in the view.
- **Live figures** keep CS-547's rules: each names its source and when
  it was read, under its section; an unread source is a warning naming
  it, never "nothing in progress"; what the figures leave out folds
  under one line.
- **Model.** `yourMoveOf` in `views/Work.tsx`, with `byWhatItHolds`,
  `holdsUpOf` and `moveAgeText`, tested in `test/dynoWorkMove.test.ts`
  with a fixture for each section, its ranking, ages and fold, and the
  view as it renders.

### The Release view (CS-744)

The roadmap's first view, and the one to share with a leadership team:
pick a release, and one screen says what is left in it and what holds
it. Exceptions lead, there are no dates and no priorities, and the
owner's attention is what it saves.

- **Story.** The owner, or someone above the project, asks "where is
  alpha.1?". Five figures answer at a glance, each a number with a line
  under it: milestones left (and how many are done), work left, gates
  (decisions and outside waits), ready now, and exceptions. A sentence
  restating them was tried and cut in review: each figure once.
- **Releases.** The picker (`release=`) offers the open releases in
  ladder order, alpha.1 first and by default; a proposed release joins,
  dashed, with the switch on. A release's milestones are those it is
  the first to need (`releaseBandsOf`); a later release says which
  earlier ones come first and links to them.
- **What holds it.** The gates: every open decision and outside wait on
  the release's work, reached from its milestones through their items'
  needs, never through another release's milestones. Each gives who
  decides or whom it waits on, whether it can be answered now, how long
  it has been open (from when it entered its state, else its creation),
  the milestones it holds and the work behind it; most work behind
  first. A default and a deadline show when the record has them;
  hitld's read API has no field for either yet, and a note says so.
- **Milestones left.** A row each, in the planner's order (`planOf`'s
  bands): its title, its clauses as pips with "2 of 4 checked", its
  work left in items (its items and the open work they need), what is
  ready and the gates on its way. A clause is checked, as hitld reads
  it, once every item linked to it is done and the milestone's check
  has passed; "items done, check not passed" and "no item linked yet"
  are named apart. A row opens to its outcome and its clauses, each
  with its open items; items linked to no clause yet (`c?`) are listed
  apart. A proposed milestone is outlined dashed and says so.
- **Sizes.** Items now. Once estimates exist, tokens as a range: the
  sum of the estimates there are, to that plus each unestimated item at
  their median, labeled with how many are estimated. Never a time.
- **Ready to start now.** The release's work with nothing open before
  it, in the Ready stage's blue swatch, most waiting behind first.
- **Exceptions.** The Health view's exceptions that touch the release
  (`releaseExceptionsOf` in `workHealth.ts`, `HEALTH_RULE`): its
  crossings, and every other exception on its milestones or their
  items. It is the Health view's own list, so it follows the rules
  above (CS-1653): no old proposals, and no claim an alive executor in
  the orchestrator's log holds. The count links to the Health view with the release picked.
  Without a view with ID `health` it falls back to one rule
  (`EXCEPTION_RULE` in `workModel.ts`: the release's crossings and the
  open items two or more of its milestones name) and opens a list in
  place.
- **Layout.** The picker, the five tiles (three columns at tablet
  width, two narrow), then What holds it, Milestones left, and Ready to start now,
  each a card. Numbers are tabular, widths are reserved, and nothing
  bolds on hover or selection: the chosen row is tinted. Narrow, the
  gates' table and the milestones' rows stack, each number labeled.
- **Model.** `releaseViewOf` in `bench/suite/workModel.ts`, tested in
  `test/dynoWorkRelease.test.ts`.

### The Path view (CS-746)

The roadmap's second view: pick a target, and it draws only what lies
upstream of it, small enough to draw with arrows. It answers "why isn't
this done?" for the owner, and for anyone above the project who asks
about one release, milestone or item. The 600 open items as one
flowchart answer nothing; the upstream of one target, collapsed to
milestones, does.

- **Where it is.** `?view=roadmap&roadmap=path`, after Release. The
  target is in the URL, so a link opens the same path: `focus=CS-<n>`
  names a milestone or an item (the retired Dependencies view's
  center, the same field), and otherwise the release picked
  (`release=`, alpha.1 by default) is the target. The release picker, or a search for any
  milestone or item by ID or title (Enter takes the first match, the
  arrow keys walk them), chooses it; every node but a group has a
  re-center button that makes it the target, and "Back to the path to
  alpha.1" returns. Retargeting adds a history entry, so Back works. It
  follows the shared Proposed switch.
- **The sentence above the drawing** answers "why isn't this done?" in
  three parts, counted in items and milestones, never in time: how long
  the longest chain left is (its milestones, items, gates and earlier
  releases, and how many chains are as long), the gates open on the
  path and how many can be answered now, and what can start now, with
  up to three of the items on the longest chain named under it.
- **What is upstream** (`pathViewOf` in `bench/suite/workPath.ts`). A
  release reaches what it needs; a milestone what it names; an item its
  open needs; and so on, through needs. Done and dropped work ends a
  chain. For a release, an earlier release's milestones are that
  release's (as in the Release view): it is one node, its own path one
  click away. Each open item is drawn inside the milestone that holds
  it. A milestone named on the path holds all its open items; one
  reached only through an item's need holds only the items on the path,
  and says "2 of its 9 open on this path". An item in no milestone is a
  node of its own.
- **Gates** are the decisions and outside waits on the path, each a node
  of its own, hatched in its kind's ink, with who answers it and whether
  it can be answered now. A gate is never grouped, nor is a node a gate
  holds, so every gate shows what it holds.
- **The spine** is the longest remaining chain, in nodes, drawn along
  the top with accent arrows. Between chains of one length it takes the
  one with more open work items on it, then the one whose nodes have
  the lower numbers, first node first, so the same board always draws
  the same spine; the sentence says how many are as long.
- **Layout.** Layered left to right, the target last: a node's column
  is how far it is from the target along its longest chain, so short
  chains sit near the target and the spine takes the first lane of
  every column. Other nodes in a column follow where their arrows go,
  then milestones, releases, gates, items and groups. Positions come
  from the model alone, so hovering (which brightens a node's arrows
  and dims the rest), choosing or opening a node moves nothing. Nodes
  are a fixed size: the stage as a strip down the left edge, the ID
  with its kind's mark, the title on its own line, then a line of
  counts. The drawing scrolls sideways in its own box, with an edge
  fade while more lies to the right.
- **Groups: overview by aggregation.** Three or more nodes off the spine
  whose one arrow goes to the same node, and that have nothing open
  before them or lead straight to the target, are drawn as one group
  ("16 milestones, each leads straight to beta.1"). It opens in place
  to its members, each with its counts and a re-center button.
- **Opening a node.** A milestone opens in place, over the drawing, to
  its open items on the path, the ready ones marked in the Ready stage's
  blue. Nothing else changes position. Escape closes it and returns
  focus to its toggle.
- **Ready work** is marked by the Ready stage's blue swatch on any node
  that has some, and counted in its line.
- **Loops.** Milestones can wait on each other through their items. The
  arrow that closes such a loop is left out of the drawing and named
  under it.
- **Scope.** The scope doesn't narrow a path, and a note says so.
- **Nothing is applied from the page.** IDs open the item in the pane;
  no command is shown.
- **Checked** in both themes, at 380 px (the drawing scrolls in its box,
  and the page doesn't), with the keyboard only, and with a clean
  console. Nothing in the view animates; under reduced motion the opened
  panel appears without its grow.
- **The waves grid** of the Dependencies view, the wave chart this view
  was meant to replace, went with that view (CS-775).
- **Model.** `pathViewOf`, `whyNotDone` and `pathTargetOf` in
  `bench/suite/workPath.ts`, tested in `test/dynoWorkPath.test.ts`.

### The Projects view (CS-748)

The roadmap's second view, after Release: each project as a bet. The
owner found CS-693's Projects tab hard to parse: its decisions didn't
read as part of their project, and it was crowded and hard to scan down.
This view answers what a leadership team above the project asks of each
bet: what it promises next, where it lands, how much of it is checked,
what it has cost against its appetite, and what it waits on the owner
for. No dates and no priorities.

- **Where it is.** `?view=roadmap&roadmap=projects`, mounted by
  `views/workProjects.tsx` (place `roadmap`, order 30). It keeps the
  older view's ID, so it takes that view's place and old links keep
  working; CS-693's view is retired (CS-775; "The retired older views"
  below).
  The view is `ProjectBetsView` in `views/Projects.tsx`, the model
  `projectBetsOf` in `bench/suite/projectBets.ts`, tested in
  `test/dynoWorkProjects.test.ts`.
- **Exceptions lead.** One line of figures above the grid: the projects
  shown, the owner's open decisions (in how many projects, how many can
  be answered now, in the decision kind's ink), the open milestones with
  no clauses yet, and the projects with no open milestone. Then a one-line
  key.
- **One row per project, on one grid.** Rows sort by the project's next
  release: the earliest release that is the first to need one of its
  open milestones (CS-685's bands), then where the planner reaches its
  first milestone, then by number. A quiet group head names each run
  ("Next in alpha.1, 9 projects"); projects whose milestones no release
  needs come next ("No release yet"), and projects with no open
  milestone last. No item lanes.
- **A row** is the project's ID and title, bold; its next milestone's
  outcome on one line ("Next: …"; the tracker gives a project no outcome
  of its own); and its own open decisions as badges under the name, in
  the decision kind's ink, the owner's answerable ones first, solid when
  answerable now, dashed when proposed, three shown and "n more" to open
  the row. Then three columns: **where it lands**, a slot per release in
  ladder order and one for None, each with how many open milestones that
  release is the first to need, the next release ringed in the release
  kind's ink; **clauses checked**, a bar with a segment per milestone as
  wide as its clauses, filled green as far as they are checked, hatched
  where the items are done and the check hasn't passed, dashed where the
  milestone has no clauses yet, with "n of m" and how many milestones
  aren't shaped; and **spend against appetite**, only once a record
  carries an appetite, an estimate or tokens spent. Until then there is
  no column, and a sentence says so; never an empty bar. A project with
  an appetite and no estimates reads "Appetite 400k, no estimates yet".
- **Opening.** A row opens to its milestones on the same grid, a step in:
  each with its outcome, its release slot, its clauses as segments, its
  items done, and the decisions on its way (its items' open needs, any
  project's). A milestone opens to its items: stage swatch, ID and title,
  the clause it is linked to, and its stage, open first. Open all opens
  every project.
- **Every ID** is an `ItemRef`: its kind's mark, its short title, the
  hover card, and a link that opens the pane. The selected project,
  milestone or item is tinted, never bolded.
- **No movement.** The columns are set on the grid (`--work-projects-*`
  custom properties), never by a row's content, so every row and
  milestone row align at every width (checked: one column layout across
  43 rows, with and without the pane). Numbers are tabular; Open all's
  words share one cell (`ReservedText`); a chevron with nothing to open
  keeps its place, hidden. Nothing animates, so reduced motion changes
  nothing.
- **Widths.** Under 820 px of view the slots and numbers narrow; under
  560 px each row stacks (name, decisions, slots that name their
  release, the bar), the same for every row.

### The Health view (CS-745)

The page's third tab (`view=health`): what is wrong in the work graph,
each with a proposed fix. It replaces the project matrix, whose one real
job was spotting loops.

- **Story.** The owner opens it to ask "is the plan sound?", and someone
  above the project to ask "can we trust these figures?". The answer
  leads: how many exceptions, how many need the owner, how many the run
  can fix. Then each kind that finds something, the ones that need the
  owner first; then one card naming every other check, clean or unread.
  A clean graph says so in a heading, "Nothing is wrong in the graph".
- **Two sorts of rule.** Graph rules make the graph wrong: milestone
  loops, release crossings, items in two milestones. They belong in
  `hitld work check` (human-in-the-lead #388 and #298), and this view shows
  them until hitld enforces them; each section says which sort it is.
  Judgment signals stay here: planned work in no milestone, decisions
  due, spend past appetite, claims with no live dispatch, and work
  merged but still open. What `hitld work check` itself reports leads,
  when it reports anything.
- **Old proposals aren't here** (CS-1653). The view once listed
  proposals filed over 14 days ago, and on 2026-11-29 that was 65 rows
  the owner already has: the "Proposals for you" card and the Proposals
  view group them with the call each needs. Two lists of one thing made
  the real exceptions hard to see, so the `old-proposal` kind is gone
  and Proposals is the one place. A proposal that makes the graph wrong
  (a crossing through one) still shows, as the crossing.
- **A claim the orchestrator runs itself isn't a stray** (CS-1653).
  "Claims with no live dispatch" read only hitld's ledger, so every
  executor an orchestrator's own scripts started (no hitld dispatch)
  showed as an exception while it ran. The board can now read that
  orchestrator's log of the executors it starts: a plain text file
  outside the repository, found through `CESIUM_EXECUTORS_LOG`, which
  the owner sets locally (the board never holds a path of its own).
  Its lines are `<UTC> start CS-<n> ...`, `<UTC> pid <pid> CS-<n>` and
  `<UTC> exit CS-<n> rc=<code>`. An item is alive when its last `start`
  has no later `exit` (lines in order, not by time) and the pid logged
  after that start, if any, still runs. A claim on an alive item isn't
  listed. With no file set, or one that can't be read, the rule is what
  it was: nothing is left out, and the Work page's live sources list
  says when the log couldn't be read.
- **Whose move.** A kind whose fix changes scope or a release needs the
  owner ("Needs you"); the claim kinds are the run's ("For the run").
  `healthForOwner` gives Your move that subset and its count (CS-753
  lays it out); the Release view's Exceptions count is
  `releaseExceptionsOf`.
- **A row.** The entity at fault with its kind's mark and title, and the
  releases it touches; what is wrong, in a sentence; then the fix, in a
  sentence. Every ID in a sentence is an `ItemRef`, with its title cut to
  fit and whole in its hover card. Under the fix, the command that does
  it, in full, with Copy command (when the browser refuses, the command
  is selected for the keyboard's copy), and Open on the entity whose
  file the fix changes, in the pane with its path and Open in editor.
  Nothing is applied from the page. Every command is hitld 0.1.0-rc.1's
  (`work check`, `work unclaim`) or git's (`branch -d`, which refuses an
  unmerged branch).
- **The fixes are the moves the owner made.** Tonight's loops ended by
  keeping each item in one milestone, the one whose release needs it
  first (CS-88 in CS-458, alpha.1); CS-341's crossing ended by moving it
  into the milestone inside the release that needs it (CS-595, beta.1).
  The words propose exactly that. A loop with no doubled item proposes
  breaking its smallest wait (`loopTies`).
- **It reads the whole graph,** proposed milestones and items included:
  a proposal can make the graph wrong (CS-341's crossing ran through
  CS-534, a proposal), so the shared Proposed switch doesn't apply. The
  scope narrows it to exceptions that involve an item or milestone in
  the scope, and a release filter (All, then each open release with its
  count; `release=`) to those touching one release.
- **What the board can't tell.** Decisions' defaults: hitld's read API
  has no default or deadline field yet, so "Decisions due" is listed
  under "Can't tell yet" with the reason, and works once the field
  arrives. Spend past appetite waits on appetites, which shaping sets.
  The claim kinds read the live run (`hitld work claims` and the
  ledger); when either can't be read, they say so rather than read as
  clean.
- **Layout.** The figures, the filter and a line on what it reads, then
  the cards, one surface level as the board's others. Numbers are
  tabular, the figures' words are `ReservedText` (choosing a release
  moves nothing), a chosen row is tinted, and nothing bolds on hover or
  focus. Narrow (under 560 px of view), the releases go under the
  entity and the indents go. The view has no motion of its own, so
  reduced motion changes nothing in it.
- **Model.** `healthOf` in `bench/suite/workHealth.ts`, tested in
  `test/dynoWorkHealth.test.ts` on a fixture for each kind, with
  tonight's two loops and the CS-341 crossing rebuilt from the tracker
  before the owner fixed them.

### The Proposals view (CS-750)

The page's Proposals tab, mounted from `views/workProposals.tsx` with
`id: "proposals"`, so it takes the place of CS-688's tab (whose code
left `Work.tsx` with CS-753). Promoting a proposal
is the owner's call (hitld 04 §4.6); the view makes each call easy.

- **Story.** The owner opens Proposals and asks "what do I do with
  these?". The answer is a call per proposal, in words: commit it, hold
  it, or drop it, with the rule that recommends one. Proposals are
  candidate commitments (CS-686), and the owner's attention is what the
  view saves: the ones holding committed work up come first.
- **Audience.** The owner first; then the chief of staff, who acts on
  the calls. Nothing is applied from the page.
- **Groups, by why each is proposed.** Five, in this order, each a card
  with its count and its rule under its name ("None now" when empty).
  The first two come from the graph and hold with or without a header;
  the rest from the header alone, never from a guess at the text.
  1. **Needed by committed work** (the exception that leads): a planned
     or in-progress item needs it, or a committed milestone names it.
     The card has the attention rule at its edge.
  2. **Waiting on a decision or study**: an open decision, or an open
     learning milestone, comes before the commit.
  3. **New**: its header makes the case for now; the oldest filed first,
     as the chief of staff brings them about five at a time.
  4. **Deferred**: its header's source or why now says it was deferred
     or is for later. None does on 2026-11-20: the owner's deferrals and
     the "later" copies have no header yet.
  5. **No header yet**: no header and nothing in the graph says why. An
     exception of its own (CS-680 writes the headers), with one button
     that copies a single question asking for all of them.
- **A row.** On the left, the proposal (`ItemRef`), its flags, and its
  header: source, why now (up to three lines; the whole of it on hover),
  rough size, age, and the decider when it isn't the owner. Without a
  header, one line says so plainly, with its age from the tracker. Then
  what the graph says, an item per line: Needed by, Waits on, Dropped
  need, Holds (a proposed milestone's constraints, each with its state),
  and, quieter, Starts after (its other needs: committing isn't
  starting). On the right, the call: "Recommended" and the call's name,
  the milestone a commit would put it in when the graph names one (a
  milestone that names it, else the committed milestone of the work
  that needs it), the reason, and three buttons of one width, Commit,
  Hold and Drop, the recommended one filled. Narrow (under 640 px of
  view), the call drops under the proposal.
- **Age.** The header's filed date, else when it became proposed (the
  board's state history), else its creation, said as "filed", "proposed"
  or "created" so the reader knows which.
- **Flags**, outlined (never filled, so they don't read as a stage): No
  header; Committed work inside (a proposed milestone with planned or
  in-progress constraints); A need was dropped; Two weeks old (a header
  filed 14 days ago or more: CS-686 brings it back once); Not shaped
  (only on a new one whose call it changes).
- **The recommendation** follows these rules, the first that matches
  (`recommendOf` in `workProposals.ts`); there is no score:
  1. Needed by committed work: commit it, after any decision before it,
     or take the need away.
  2. A proposed milestone with committed work inside: commit it.
  3. Waiting on a decision or study: hold it until that is answered.
  4. No header: hold it and ask for its header. **Drop is never
     recommended without a header**: the "later" copies are kept for the
     owner's review (CS-686's answer).
  5. A need was dropped: drop it, its premise may be gone.
  6. Deferred: hold it for review with its batch.
  7. New and shaped (an item says what done is; a milestone owes
     shaping nothing): commit it.
  8. New, not shaped, two weeks old or more: drop it with that reason.
  9. New, not shaped: hold it and send it to shaping.
- **Nothing is applied.** hitld 0.1.0-rc.1 has no command to commit or
  drop a proposal (`hitld --help`, checked 2026-11-20), so each button
  copies a question for the chief of staff: the call, why it's proposed,
  the view's recommendation and its reason, the decider when it isn't
  the owner, and `npx hitld work show <ID>` to read it, the one command
  shown, which exists in rc.1. The line under the tabs says so. A toast
  confirms the copy, or says the browser refused.
- **IDs.** Every ID shown carries its short title: the rows and lists
  through `ItemRef`, and an ID inside prose (a header's field, a group's
  rule, a reason) through the same reference, its title cut to 26
  characters so it flows with the sentence; the hover card carries the
  rest. The reasons name none of the row's own relations: those sit
  beside them with their titles.
- **The tiles** at the top, one per group (five across, three at tablet
  width, two narrow), each a number, the group's name and a line: what
  it holds up, how many answers it waits on, how many are ready to
  commit. A tile moves to its group and focuses it; the scroll is smooth
  unless reduced motion is asked for, when it jumps. Needed and No
  header take the attention rule when not empty; the rule's width is
  reserved on every tile.
- **Arriving with one chosen.** Your move links here with `?item=`. Its
  group shows all its rows, and the row is tinted and brought into view
  once on arrival. A group shows eight rows, then "Show all".
- **No movement.** Numbers are tabular, nothing bolds on hover or
  selection (the chosen row is tinted), the buttons keep one width, and
  the flags and fields reserve their columns. Reduced motion turns off
  the smooth scroll and the buttons' transitions.
- **Scope.** The scope narrows the view to its items and milestones, as
  every view.
- **Data.** Only the board's snapshot (`/work-api/query.json`): the
  proposals' text for the header, their needs and the state history.
  The board carries no field for a deferral or for a header's age apart
  from its "Filed" date.
- **Model.** `proposalsViewOf` in `bench/suite/workProposals.ts`, built
  on `proposalsOf` (CS-688), tested in `test/dynoWorkProposals.test.ts`
  with a fixture for each group and exception.

### The Order view (CS-749)

The roadmap's fourth view, after Release, Path and Projects: pick a
release, and it shows the order the planner takes its work in, each
project a lane so the interleaving shows, with each item's size. It
answers "what comes next, and in what order?" for the owner, and "how
much is left, and how fast does it go?" for anyone above the project,
without a date or a duration. It replaces the Plan view (CS-692): the
owner liked its interleaving across projects but not its executor-slot
setting, which varies through a project, and found its legend
unlabeled, its intro text unhelpful and its bars' hover and tooltip in
conflict (2026-11-20).

- **Where it is.** `?view=roadmap&roadmap=plan`, mounted by
  `views/workOrder.tsx` (place `roadmap`, order 40). It keeps the Plan
  view's ID, so old links open it. It follows the release picker
  (`release=`) and the shared Proposed switch.
- **Figures first.** Five tiles: the items in order (and in how many
  projects), the size, how many items run at once in history, how many
  start next, and how many wait on a gate (decisions and outside waits,
  in the attention ink). A line under them says what comes first
  ("Comes after alpha.1 (61 items)", each release a link), and names
  only the exceptions there are: items pulled in from a later
  release's milestone, items in no milestone, loops of needs, what the
  history couldn't time, and how much of the release the scope shows.
- **The order** is `orderPlanOf`: `planOf` (work in progress first, then
  the release bands, then hitld's queue rule; an item starts once its
  needs are done) with as many slots as runs typically had at once. A
  release's rows are the items its band works, by start, then rank.
  Decisions and outside waits are not in the order: the items behind
  them carry a cap in the gate's ink, and the order assumes them
  answered in time.
- **Sizes.** Items now, and the figure says "no token estimates yet".
  Once estimates exist, tokens as a range (the Release view's rule,
  `sizeOf`): the sum of the estimates there are, to that plus each
  unestimated item at their median, labeled with how many are
  estimated, and the list gains a column with each item's estimate.
  Across, a bar is as wide as its size.
- **Concurrency is history, not a setting** (`concurrencyOf`). A span
  runs from an item's In progress to its next state in the board's
  history, and work in progress now runs to now (from its claim, when
  it is on another branch). Each day with work in progress gives its
  most at once; the tile shows the fewest and the most of those as a
  range, labeled "At once, in history", over how many days. The order
  plans with the typical day's most (the median, rounded up), and
  "Starts next" marks the first ready items, as many as the most runs
  have had at once. A span claimed and closed at one commit time
  (landed as one merge) can't be timed: it is left out, and a line
  says how many.
- **By project.** A lane per project, in the order each project's
  first item comes, named by its `ItemRef` and its count, the names
  sticky at the left. Across is how much of the release's work comes
  before an item; each item is a bar filled by its stage, a cap in a
  gate's ink when it waits on one, an accent line under it when it
  starts next, dashed when proposed. The key above it names every
  color and mark in words. A bar is at least 6 px (3 px narrow): a long
  release scrolls sideways in its box, never the page.
- **One card per bar.** A bar's card is the shared hover card
  (`WorkCardBody`) with its place in the order in the footer ("#4 in
  alpha.1's order · Click or Enter for details"). The pointer and the
  keyboard share one active bar (`barReducer`): the bar under the
  pointer, else the bar focused from the keyboard, so exactly one card
  is open. A bar shows no other hover state than the card's outline;
  the keyboard-focused bar keeps a thinner outline while the pointer
  shows another's card. A click opens the item in the pane and leaves
  no card behind; Escape closes the card. The lanes are one tab stop:
  the left and right arrows walk the order, up and down move to the
  nearest bar in the next lane, Home and End jump to its ends, and
  Enter opens the item.
- **The sequence.** The same order as a list: the rank, the stage's
  swatch, the item's `ItemRef` (every ID with its title and the hover
  card), its project, and tags for starts next, the gates it waits on
  (with the kind's mark) and pulled in. One grid sets the columns for
  every row (CSS subgrid), so no row's content moves another's; the
  chosen item's row is tinted, never bolded. Numbers are tabular, and
  the rank column is as wide as the longest rank.
- **Help.** The info button beside the release picker opens "Reading
  the order": what across means, how the planner orders the work, the
  sizes, and how the history is read, with its days. No intro text sits
  above the view.
- **Nothing is applied from the page**, and it shows no command.
- **Widths.** Five tiles, three at tablet width, two narrow. Under 560
  px of view a lane's name takes its own line above its track, and a
  row of the sequence stacks its project and tags under its item.
- **Motion.** Nothing in the view animates; the hover card and the help
  popover appear at once under reduced motion.
- **Model.** `concurrencyOf`, `orderPlanOf`, `orderViewOf` and
  `barReducer` in `views/workOrder.tsx`, tested in
  `test/dynoWorkPlanOrder.test.ts`.

### The retired older views (CS-775)

The roadmap kept three older views behind an **Older views** menu
(CS-744) until their replacements landed: Plan, Dependencies and
Projects. The owner, 2026-11-22: "you can get rid of the older views in
the work tab." Each answered a question that a newer view answers
better, and two views of one answer drift apart, so they went, with the
menu:

- **Plan** (CS-692) is the Order view (CS-749).
- **Dependencies** (CS-694), with its waves grid and the project matrix
  under it, is the Path view (CS-746). Path answers "why isn't it done"
  for one release, milestone or item, which was the view's own question
  ("what does it wait on, what does it unblock"). The waves grid, the
  "earliest possible start" layering, and the matrix of projects waiting
  on each other have no replacement.
- **Projects** (CS-693), the project-by-release matrix, is Projects as
  bets (CS-748).

What stayed: `matchFocus` in `dependencies.ts`, since Path's search uses
it, and `planOf` and the other helpers `work.ts` shares. The Dependencies
and Projects models (`dependencyGraphOf` and its trees, `projects.ts`)
and `dependencyMatrix` went with their views. Old links keep working:

- `roadmap=deps` (and the older `waves` and `matrix`) open Path, and one
  line under the roadmap's tabs says the Dependencies view is now Path.
  `&focus=` carries over, since Path takes the same field. The note
  carries `&moved=deps` and goes when dismissed or another tab is chosen.
  `&depth=`, `&deps=all`, `&slots=` and `&psort=` are no longer read.
- `roadmap=plan` opens the Order view, and `roadmap=projects` opens
  Projects as bets.
- In an item's or milestone's pane, **Its path** (was "Its
  dependencies") opens Path with `&focus=` set to it. The hover card's
  D key does the same.

### The hover card (CS-696)

The Work page's one hover card, in place of the old map's seven plain
lines of equal weight (the owner, 2026-11-18: hard to read, and the
progress bars' colors unexplained). `HoverCard.tsx` beside `Work.tsx`;
its content comes from `workCardOf` in `work.ts`.

- **Where.** The same card on every mark that stands for work: an
  Order bar (opened by the Order view itself, so the pointer and the
  keyboard share one), a Path node, a Projects row,
  project and release head, and every row
  of the lists (Your move, the pane's trees, the chains, the tables). It
  opens on hover after a short pause and on keyboard focus, beside its
  mark and never over it: below by default, flipped or shifted along the
  mark's edge near the screen's, never across it. Escape closes it. The
  shell (`HoverCard`) takes any content, so the Flow chart's hover
  (CS-698) mounts it with its own.
- **What and how far.** The kind's glyph and the title; the ID, one
  state chip (Ready, Blocked, In progress, Proposed or Done) and the
  release it belongs to (its band in the Order view's plan, else the first
  release it gates). A set of items (a milestone, a release, a project,
  a cell) adds a small bar like its mark and the words under it, each
  beside its color: "2 done · 1 ready · 2 blocked". A lone item has its
  chip, not a bar.
- **Held up by.** Only open blockers: the open needs of its blocked
  items, and every open decision of the owner's up their chains. The
  owner's come first, set apart in amber under "Needs your answer";
  then what lies outside the set before its own items; decisions, then
  outside waits, then work. Two by name, then "+N more".
- **Slip.** One plain line against its release, read off the Order
  view's own plan (`orderPlanOf`: `planOf` with as many slots as runs
  typically had at once, from history; CS-749), so the card and the
  view agree (`planSlackOf`): a backward pass over what follows each item, the
  items that need it and the next item in its slot. "Sets beta.1's
  finish: any delay moves beta.1", or "Room to slip: about 12 items
  before beta.1 moves" (tokens once items carry estimates). A set is as
  tight as its tightest item. A small bar shows the slack hatched
  against the release's pole. It says "about": once something slips,
  the planner refills a slot another way. No time and no "critical
  path".
- **Unknowns hidden.** No line says only that something is unknown. No
  token or budget line: while across is item count, one muted note says
  so; without a release to measure against, the slip section goes.
- **Next step.** A muted footer: "Click for details · D for
  path". D opens the Path view on it (in that view, it retargets
  there); a project or a cell has no D.
- **Progress bars.** Every progress bar's segments name themselves on
  hover, "2 blocked: waiting on CS-22 and CS-23", in CS-573's stage
  colors. In the pane each segment is also a stop for the keyboard; in
  a Projects cell, a button, the cell's card labels the colors instead.
- **Size and motion.** About 320 px wide, never wider than the screen
  less 16 px; short section labels; body text at full contrast, muted
  only for the note and the footer. Below 480 px the slack's bar and the
  note go, so the card fits beside a mark mid-screen. The card fades in;
  under reduced motion it appears at once.

### The Flow chart's card (CS-698)

The cumulative flow chart is the Flow view's last card (CS-752 moved
it there from the old Flow tab; `FlowChart` is exported from
`Work.tsx`). It reads a day in the shared hover card, in
place of the line of text that used to sit under the chart (the owner,
2026-11-18: a hover card, and help with the day-to-day change). Its
content is `flowDayOf` in `work.ts`, from `flowOf`'s days.

- **Where.** Hovering the plot moves a crosshair to the nearest day and
  opens the card beside it, on the side with more room. Its anchor spans
  the crosshair and the pointer, so the card sits beside both and never
  covers the band pointed at. On a narrow screen, with no room beside
  the crosshair, the card goes above or below the chart, whichever has
  more room. The band under the pointer is underlined in the card.
- **The day.** Its date ("Today, Nov 19" for the last, read from the
  snapshot), then each stage in the chart's stacking order, top band
  first, with its swatch, its count and its change from the day before
  ("+3", "−2"), and the total under a rule. The largest change, by size
  and either sign, is bold with its stage; zeros are muted. The first
  day has no day before it, so it shows counts only and says so. Changes
  are day steps, never time.
- **What moved.** Each move between two day-ends, grouped: "Finished"
  (into Done from any stage) first, then the largest groups, "Blocked →
  Ready", "New → Proposed", "Ready → Dropped". The card names three
  items in its first two groups, with "+N more", and counts the rest. A
  stage's change is what entered it less what left, so the groups and
  the counts always agree.
- **Keys and clicks.** The plot is one stop for the keyboard (a slider
  whose value reads the day in words): ← and → step through the days
  with the card following, Home and End jump to the first day and today,
  Escape hides the card until the next step. A click or Enter lists the
  day's moves in the pane, each item opening its own pane with the day's
  list as its way back. The legend still lists a stage. The footer says
  "Click for what moved · ← → for other days".
- **Motion.** The shell's fade, dropped under reduced motion; the card
  follows the crosshair without animating.

### The Flow view (CS-752)

The page's Flow tab (`view=flow`): how well the system and the owner
work together, so the product builder and anyone above the project get
answers without asking a person. It replaces the old Flow tab's
Measures card; the cumulative flow chart stays, as its last card.

- **Story.** Someone asks "how is it going?" or "is the system getting
  better?". Exceptions lead: a "Needs a look" card lists every measure
  outside its band now, each with its band, where the band came from
  and one line on what to do. Four figures answer at a glance: merged
  in the last 7 days, your decision time, the first-pass merge rate and
  how many measures are out of band; each goes to its measure. Then six
  groups, one card each: Cost, Throughput, Latencies, Quality, You and
  the system, and The machine. No vanity counts: every measure says
  what to do when it moves the wrong way.
- **A measure.** Its name and an info mark that says how it is read
  (its sources and their limits); its line on what to do; its value
  with its basis under it ("Median of 49; 90th percentile 12 h", or
  how many items have tokens); a split where one tells more (decision
  time by door and by now or digest, check failures by cause); up to
  three items behind it, each an `ItemRef` with words ("waiting 7.4
  days"); and its trend over runs, with the band's edge dashed and
  points outside it in the attention color. Durations are drawn on a
  log scale, and the axis says so. "No band set" is said, not hidden.
- **Can't be told yet.** A measure no record can answer sits in its
  group's last lines with the reason and what would tell it, never as
  an empty chart: money (no price is recorded), spend against appetite
  (no milestone has `appetite_tokens`), check run time (the ledger's
  `verified` has no duration), worth asking and reversals (only hitld's
  trust record has them, and `hitld rights trust` is the owner's, from
  the primary checkout), corrections (no record holds them),
  contention and harness refusals (not recorded where the board reads).
  A stated value never claims more than its inputs: under five values
  it says "too few to call", and ledger pairs written in the same
  second (recorded after the fact) are left out and counted.
- **Runs.** The trends are over the ledger's runs (`run-started`), each
  from its start to the next one's, labeled by its ID ("Nov 19 #1").
  Without a ledger, over the last eight weeks, and a note says why.
- **Dates.** From git: a claim is its claim commit's author date, done
  is the close commit's author date, merged is the close commit's
  committer date (a branch replayed onto main takes a new one). A
  decision is asked at the ledger's `asked`, else the commit that filed
  it. So the spans need no fix to the board's state history (CS-786).
  Executors started by hand aren't in the ledger, so set-up to started
  counts the ledger's dispatches only, and says how many claims it
  can't see.
- **Bands.** From the project's hitld policy, else hitld rc.1's
  defaults, and each says which: questions per digest
  (`attention.decisions_per_digest_max`), interrupts per day
  (`attention.interrupts_per_day_max`), time since the last digest
  (`digests.silence_max_hours`); from the run's scope, work in progress
  (`max_executors`); from shaping, spend against appetite.
- **Read from the text.** A decision's door from its "Reversibility:"
  line; whether the answer took the recommendation, from its
  "Recommended:" line against the option its answer names; a
  follow-up from a proposal's "Source:" line naming another item's
  report or review; a merge's readiness from a "Merge CS-n" decision.
- **Cost by milestone.** Under Cost, the release picked (the shell's
  `ReleasePicker`): each milestone with tokens known on its items, with
  how many of its items have them and its clauses; the rest counted in
  a line. When none has tokens, it says so in a sentence.
- **Copy as text.** A short summary for a stakeholder: merged, lately
  merged by title, decisions, first pass, ready to merged, what is out
  of band and what can't be told yet. Titles, never bare IDs. Token
  counts only when "With token counts" is checked: the owner allows it
  per copy. The view never reads hosts, sessions, dispatch IDs, notes
  or the text of logged calls, so neither the page nor the summary can
  carry them. When the browser refuses the clipboard, the text shows
  selected for the keyboard's copy.
- **Scope.** The shell's scope narrows every measure that is an
  item's; a run's measures (digests, interrupts, calls, leases) stay
  whole and say "Run-wide" while a scope is set. No Proposed switch.
- **Layout.** The as-of line with Copy as text and its checkbox; the
  figures (two columns under 760 px); Needs a look; the six groups; the
  stages chart. A row is three columns (name, value, trend); under 760
  px the trend goes under, and under 560 px everything stacks and an
  item's words go under its title. Numbers are tabular; the trend's
  caption keeps one reserved line whether it shows the axis or a run's
  value; nothing bolds on hover or focus, and a measure jumped to is
  tinted. While a new read comes in, the last answer stays, dimmed.
- **Keys and motion.** Each trend is one stop for the keyboard, a
  slider over the runs: ← and → step through them, Home and End jump,
  and the caption reads the run; a screen reader gets every run in its
  description. A figure's jump scrolls smoothly, instantly under
  reduced motion, and the dimming's fade goes too.
- **Data.** `GET /work-api/flow.json` (`flowReader` and `readFlow` in
  `scripts/workBoard.mjs`): takes no parameters. One `hitld ledger
tail` (cut to the fields the measures read, `flowEventOf`), and git
  with argument arrays only: HEAD, one `ls-tree` and one `cat-file
--batch` of the items, the items' history with both dates (`log -p
-U0`, at most 4,000 commits), and the reverts. Kept while HEAD and
  the ledger file hold, so a warm read runs one `git rev-parse` and a
  stat. About 0.4 s cold on this repository.
- **Model.** `flowViewOf` and `flowText` in `bench/suite/workFlow.ts`,
  tested in `test/dynoWorkFlow.test.ts`: the endpoint on a throwaway
  repository, every measure group on a hand-made answer, the summary,
  and CS-704's read budget on this repository.

### The Agents view (CS-517)

The page's Agents tab (`view=agents`): the agent system's records as
human-in-the-lead keeps them, the pages Flow promised "when HITLd records
them".

- **Story.** The owner, or the chief of staff on the owner's behalf,
  asks "can the agents keep working, what is waiting to land, has
  anything stepped in, and what has it cost?". Four cards answer in that
  order: Quotas (what is left of each limit, and whether the dispatch
  gate lets work start), Merge queue (each checked branch and where it
  stands), Controllers (the latest steps of the loops that act on the
  measurements, and why) and Tokens (per milestone and per
  item). Flow answers "how well is it going"; this answers "what is it
  doing now", so it shows records, not measures.
- **Audience.** The owner and the chief of staff, and engineers who
  want to check the agents without reading hitld's JSON. Every figure
  is in words a stakeholder can read: "50% of the limit left above the
  5% reserve", "Approved since 14:03", "1.6M tokens recorded on 6
  items".
- **Sources, on every card.** Each card ends with its source, the
  command it came from, and the time it was read, and Quotas also with
  when hitld measured the use. The head says which hitld and which
  record versions were read, and when, and that the page reads only.
- **Versions.** The adapter checks `hitld version`'s ledger entries
  (version 2) and the metrics data contract
  (`metrics_schema_version`, version 1) before anything reaches the
  page. With hitld missing or either version different, the page says
  so in a callout with fixed words and the versions it reads, never
  hitld's output; the dev server answers 503 and logs the detail. One
  source that fails (the quotas or the ledger) leaves the other cards
  standing, and its card says so in fixed words.
- **Quotas.** The gate's mode leads ("Normal dispatch", "Economize",
  "Critical path only", "Stopped at the reserve"), in its tone and in
  words, with hitld's reason. Then a row per quota: its name; its
  window, source, confidence and whether it is hard; a bar of use
  against the limit with the reserve hatched at its end (drawn only:
  its words carry it, and it has an accessible label); and its figures:
  what is left above the reserve (in the critical tone at or under the
  reserve), use of the limit, when measured, when it resets, and where
  the forecast says it reaches the reserve.
- **Merge queue.** hitld's fold of the ledger, in the board's words
  (`foldQueue`): "Queued" after a passing check, "Approved" once a
  `merge-approved` names its branch, "Turned down" after a failing one
  (the board's "rejected"), gone once merged or reverted. hitld's own run
  state has no approved state and drops a failed branch at once, so this
  is a fuller fold, and a corrected entry is read as hitld's other folds
  read it (`effectiveEvents`). A merge done by hand records no `merged`
  event, so the page drops any entry whose item is done or dropped since,
  whatever its state, and keeps a turned-down one while its item is open,
  so the owner sees what went back to its executor. A row is the item
  (`ItemRef`), its state, since when, and its branch. Under the rows,
  what each state means, in the page's words (never in a tooltip alone).
  Then "Recently merged", the last eight merges and reverts.
- **Controllers.** hitld 0.1.0-rc.1 records two controllers' steps, in
  these shapes (its ledger validation, which the tests read the fixtures
  through): the dispatch gate, the quota controller (`paused` names the
  `limit` that stopped dispatch, by the policy's name, and when it
  `resets_at`; `resumed` gives a `reason` of `reset` or `budget`), and the
  watchdog (`stalled`, which it records for every step it takes, with the
  item, the ladder's `step` and a coded `reason`: `no_progress`,
  `deadline`, `limit` or `exited`). Codes become words ("Paused dispatch
  at the claude-weekly limit; the limit resets Thu 14:00", "Stalled (it
  made no progress), so it poked it"), and a value outside hitld's codes
  is dropped, never shown as written. Free text on those events (`notes`)
  isn't read. The `poked`, `interrupted` and `abandoned` that follow
  aren't shown as the watchdog's steps: an orchestrator records the last
  two by hand too. The gate shows its mode now (from the Quotas read) and
  its last steps; the watchdog its last eight. With none, each says so in
  a sentence. A note says the others, and replay with other settings,
  come with hitld's Controllers milestone (`hitld control evaluate` isn't
  built), and the page never runs it.
- **Tokens.** Two columns, by milestone and by item, largest first.
  A milestone sums the tokens on its items (its constraints that are
  items), with how many are recorded; an item shows its tokens and how
  many of its dispatches reported a count. The first ten items show,
  with "Show all". Under them, the caveats, each when it applies: the
  figures are always lower bounds (an executor started by hand never
  reaches the ledger), naming the dispatches that reported no count when
  some did; and when an item sits under more than one milestone with
  tokens, it counts in each, so the milestone figures add up to more than
  the items' total. Flow's Cost card shows the same sums for the release
  picked, beside each milestone's appetite; a link opens it. With none
  recorded the card says why.
- **Privacy.** Only display fields reach the page, each by name: a
  quota's ID (the policy's name for it), unit, window, source, limit,
  reserve, use, times, confidence, headroom and forecast; the gate's
  mode, allow flags and reason; a ledger event's kind, time, item,
  branch, and the codes above. Never a host, session, harness reference,
  dispatch ID, note, logged text, the project's ID, the digest's text or
  an account detail. Strings are capped in length, with an ellipsis. The
  gate's reason is the one free text from hitld (it copies a quota's
  last note into it), so it is read capped, and rc.1's notes are fixed
  words.
- **Scope.** The shell's scope narrows the merge queue and the tokens
  (items, and milestones by `msInScope`); Quotas and Controllers are
  run-wide and say so while a scope is set. No Proposed switch.
- **Read again and errors.** Read again is never disabled while a read
  runs (a disabled button drops the keyboard's focus): it carries
  `aria-busy` and ignores a press until the read ends, and a polite
  status says "Reading again" and when it was read, for a press only (the
  minute's read is silent). A failed read keeps the last answer on the
  page under one alert, which stays mounted across reads, so a screen
  reader hears it once; only hitld missing or in another version drops
  the answer. The spinner is hidden under reduced motion; its words say
  it.
- **Layout.** The head (as-of line, Read again); then the four cards.
  Rows are grids: item, state, when, with the branch under. Tokens'
  two columns stack under 760 px; under 560 px a row stacks its item
  over its figures, and a controller's name goes over its steps.
  Numbers are tabular; nothing bolds on hover or focus. While a new read
  comes in, the cards stay, dimmed; reduced motion drops the fade.
- **Staying current.** It reads on opening, whenever the board's
  snapshot is read again, every minute while the page is visible, and on
  Read again. The server keeps a read while the ledger file holds, 30 s
  at most, since quota snapshots are written outside the ledger.
- **Data.** `GET /work-api/agents.json` (`agentsReader` and
  `readAgents` in `scripts/workAgents.mjs`), one parameter: `?fresh=1`
  (Read again) reads anew, any other value is the kept read. Three hitld
  commands with fixed arguments: `hitld version`, `hitld dashboard
--json --no-write` (writes no file and moves no digest cursor) and
  `hitld ledger tail`. Nothing writes to hitld.
- **Model.** `quotaViewOf`, `milestoneTokensOf` and the words in
  `bench/suite/workAgents.ts`; tested with the adapter, the endpoint and
  the page in `test/dynoWorkAgents.test.ts`: the exact arguments hitld is
  run with, ledger fixtures read through the installed hitld's own
  validation, fields that must not leak, the endpoint's 403, 503 and
  `?fresh=1`, and the page's focus, caveats and error states.

### The Since you last looked view (CS-747)

The page's What changed tab (`view=changes`): what changed in the plan
since a point the viewer picks, each change with the decision or reason
behind it when the record has one. It is the digest as a view: a
leadership team's weekly "what changed" without the owner writing it.

- **Story.** The owner comes back after a day away and asks "what moved
  while I wasn't looking?"; someone above the project asks it once a
  week. Four figures answer at a glance: release scope, decisions
  answered, plan changes (added, dropped and moved, with the split under
  the number) and merged and done. Each number goes to its list. Then
  the lists, what changes scope first: release scope, decisions
  answered, added, dropped, moved between milestones, merged and done.
  Proposals filed come last and closed, counted apart: they change
  nothing until the owner commits them. A line names the sections where
  nothing changed.
- **The point.** Last visit, a date, or a commit. A visit is kept in
  this browser (`localStorage`, read and written in try/catch) when the
  viewer leaves the view or the page: the commit it showed and when, one
  per commit, the last eight. The point stays put while the page is
  open. With no visit kept yet it opens on a date a week back and says
  when the first visit starts. A visit at a commit the branch doesn't
  have falls back to its time, and says so. A date is the start of that
  day in the viewer's clock; a commit is 7 to 40 hex digits on the
  branch's history. If nothing changed since the last visit, the empty
  state offers the visit before. If the tracker began after the point,
  it says so and offers the tracker's first commit instead of listing
  everything as new. The URL holds the point as `since=`: a day
  (`YYYY-MM-DD`, up to today) or a commit (7 to 40 hex digits). A value
  that is neither shows a notice, drops from the address and falls back
  to the last visit. A point the viewer picks is written with replace,
  so typing a date adds no history entries, and a day the page would
  reject (a future one, a half-typed one) is never written.
- **What counts as a change.** Read from the tracker's files at the
  point and at HEAD, never the working tree: an entity added (committed,
  or a proposal filed), dropped (or back to a proposal), reopened,
  committed from a proposal, done (work merged, a milestone reached, an
  outside wait ended, a release made); a decision answered, with its
  answer (an answer of one letter reads as the decision's Answer section,
  else that option's line); an item that left, joined or moved between
  milestones, and the releases on each side when they differ; a
  milestone or item that joined, left or moved between releases (the
  first release in the ladder whose needs name it). A claim (planned to
  in progress) isn't a change of scope.
- **Its reason.** In order: a field of its record (a drop's `reason`, a
  decision's `rationale`); the decision it follows (one answered in the
  window that its needs name, or that its commit's message names in the
  same sentence, or the only one that commit answered; a merge's own
  "Merge CS-n" decision); the sentences of its commit's message that
  name it, or the message's first paragraph when the commit changed
  little else; for something new, its own text's lead; a subject that
  credits the owner's word, "(owner, 2026-11-19)". Each says where it
  came from. When none has one the row says plainly that neither its
  record nor its commit says why, and a merge with no merge decision
  says that.
- **A row.** The entity with its kind's mark and short title
  (`ItemRef`), Proposed when it still is, and at the end the commit
  that made the change and its day, in a reserved width. Under it, what
  happened in a sentence; a decision's answer; the reason. Every ID in
  the free text (reasons, answers) is drawn as an `ItemRef` with its
  title, except the row's own, whose title heads the row. A section
  shows six rows, then Show all, whose words share one cell.
- **Copy as text.** A short summary for a status update: a line for the
  point, then each section with a line per change, titles in place of
  IDs, answers cut at 140 characters, at most eight lines a section,
  proposals counted. When the browser refuses the clipboard, the text
  shows selected under the head for the keyboard's copy.
- **Scope.** The shell's scope narrows to changes that involve an item
  or milestone in it. The view reads the whole tracker and has no
  Proposed switch: proposals are their own section.
- **Layout.** The point (Since, the three ways, one reserved slot for
  whichever control shows) with Copy as text at the end; a note under
  it; the four figures (two columns narrow); a line on the span
  compared; then the sections, one card each. Numbers are tabular,
  nothing bolds on hover or selection, and the row of the item open in
  the pane is tinted. Narrow (under 560 px of view), the commit goes
  under the entity, the row's title may wrap to two lines, and the
  indents go. While a new point reads, the last answer stays, dimmed.
  The view's one motion, a figure scrolling to its list, is instant
  under reduced motion, and so is the dimming.
- **Data.** `GET /work-api/changes.json?commit=<hex>` or
  `?date=<ISO 8601>` (`changesReader` and `readChanges` in
  `scripts/workBoard.mjs`): git only, never hitld's store, with every
  ref and date checked against a fixed form before it reaches git and
  git run with argument arrays. Ten git processes on a first read (both
  trees, one batch of blobs, the mainline log with its diffs, the
  Work-Item trailers); kept per HEAD and point, so a warm read runs one
  `git rev-parse`. A refused point answers 400 with fixed words.
- **Model.** `changesOf` in `bench/suite/workChanges.ts`, tested in
  `test/dynoWorkChanges.test.ts` on a throwaway repository with one
  commit per kind of change, and against CS-704's read budget on this
  repository.

## The sweep view (CS-395)

`views/SweepView.tsx`, with its model in `views/sweepModel.ts`. It shows
one sweep run: at the top of the run's report, and in Analysis until
Studies replace it (CS-405), where each sweep in a study's evidence will
be one.

- **Who it is for.** An engineer, or an agent reporting to one, who ran
  a grid of settings to answer a question ("which α draws α 1's image
  with a third of the tiles?"). They know the settings; they come for
  the answer and the evidence behind it, and they must be able to trust
  a "within noise".
- **Its story, top to bottom.** What was swept, on what, and against
  which reference, in one sentence. Then the reader places each axis:
  along x, as lines, as panels, or held at one value. Then each metric
  of a group as a row of panels (small multiples) on one y scale, so
  panels compare by eye. Then the images, laid out as the charts are.
  A click on an image opens it beside its reference, or any other point.
- **Layout.**
  - The toolbar: scene (or every scene's geometric mean), along x, lines
    by, panels by, an "at" choice for each axis left over, and the
    metric group. Image metrics come first when the run has reference
    images; otherwise tiles and triangles.
  - The answer first: above the image charts, per region (the whole
    image, each crop), how many points are within noise of their own
    reference, on how many pairs, and which are not, in words
    ("Exaggeration factor 10, error exponent 0.5, shadows off (25% of
    pixels)"). Scenes with no floor are named, with why: the reference
    was captured once, or its repeats failed. Each crop's pixels
    changed come before its FLIP. Beside reference images, the FLIP
    against the run's baseline configuration is left out: in a sweep
    that configuration is one of its own points.
  - Each metric: its heading with its unit, one line naming the x axis
    and keying the lines, the panels, and a "Table" twin with every
    point's value and its notes ("reference", "within noise (3 pairs)",
    "within noise in 1 of 2 scenes", "not settled"), each judged by that
    table's own metric. Charts carry no legend or title of their own; a panel's
    caption is its value.
  - The reference: a dashed vertical mark when it lies along x, a dashed
    line when it is a line or a setting outside the grid (beside its
    line, in its color), "(reference)" on its panel.
  - A point that didn't settle is hollow in every chart, and its image
    carries a "Not settled" badge. A group's description says so only
    when its scenes record settling.
  - The noise floor is per point: the largest difference between two
    captures of that point's own reference point, same scene and engine,
    in the metric's own field and region (never pooled over other
    reference points or engines). One rule (`verdict` in
    `reference.mjs`) gives the words, the answer, the tables and the
    bands. Charts shade each point's floor from 0 around its line, in
    its color, for one scene; over every scene there is no band, since
    each scene has its own floors, and the tables count the scenes.
    Without repeated references there is no floor, and words never claim
    "within noise": "4.1% of pixels (reference captured once)". A record
    from before per-reference floors has one floor per scene: its
    verdicts say "pooled", a note says they may call too much within
    noise, and its band is one gray band.
  - Two images of different sizes are never rescaled: "not compared
    (sizes differ)"; a reference whose captures differ in size has no
    floor, and says so.
  - A floor of one pair (two captures) is rough, and says so: "within
    noise (1 pair, rough)". Verdicts beyond noise carry their pairs too:
    "25% of pixels (beyond noise, 3 pairs)". Over every scene, notes say
    how many scenes are shown and how many have no floor.
  - Captures: in a sweep with a reference, every point and every repeat
    captures the settled view alone, taken the same way, so each floor
    pair and each point's difference compare like with like. Such a
    sweep's filmstrip has no start frame and no selection parity (its
    reference metrics take their place); its request waterfall stays.
  - The images: per panel, a table with lines down and x across, the
    panels side by side where they fit; each thumbnail says its
    difference in words ("Within noise", "25% of pixels", "Reference"). Over every scene, an "Images of" choice picks
    the scene, since images belong to one.
  - Compare: a dialog with the Images view's modes (`ImageCompare` in
    `Images.tsx`), opening on the swipe: side by side, swipe, flicker
    and, for a point against its own reference, FLIP's heatmap. "Left"
    and "Right" pick any two points. Flicker starts paused under reduced
    motion, and has a button to switch by hand.
- **Narrow screens.** Panels stack; the tables and the image grid scroll
  sideways inside their own box (focusable, labeled), never the page.

## Docs (CS-1145)

**Story.** The engine handbook is a document for stakeholders deciding what
gets built and for the 1.x team who will need to know how 2.0 differs
(`handbook/DESIGN.md` has its promise, content and upkeep). It used to be a
static page of its own, built on demand and served on its own port. It is Dyno's
page now, because the people who read it are the people who run, compare and
review the engine here, and because its figures come from the same stores Dyno
reads: `bench/results` and the pinned runs, `api/surface.txt`, the import graph
and the library build. One home means no second server to start, and a link from
a Dyno page can go straight to the tab that explains it.

**Audience.** First, whoever builds 2.0: they come to check a claim against the
code, follow an architecture diagram or find a symbol in the API reference.
Second, a reader the owner sends the export to, who never sees Dyno.

**Layout.** One rail item, Docs, in its own group, "Read", at the bottom: reading
isn't a queue, a result or an experiment. The page is two columns inside the
content area. On the left the handbook's 26 tabs in its seven groups, as a list
that sticks while the page scrolls; on the right the tab, in the handbook's
own reading column (about 72 characters for prose, figures and tables up to
1000 px). The export is a quiet panel at the foot of the list, and at the foot of the page
on a narrow screen: a button, "Export one page", and one line (a "Download" link
with the size and day, the step it is on, or why it failed or was refused). The list is the only chrome the page adds; the tab keeps its own
title, status and "checked" date, so the page needs no Dyno header above them.

**Narrow.** Below 900 px the list becomes a strip that scrolls sideways under
the rail's own, and the page uses the full width left over after the folded rail.
A "Skip the list of topics" button is the first stop for a keyboard, since the
list has 26 links.

**Address.** `#/docs/<tab>/<what the tab names>`: a section
(`#/docs/transform-graph/compiler`), a scene, an API symbol
(`#/docs/reference/Engine`). The router's `/docs/$` route carries it; the
handbook's code reads the same path (`handbook/src/nav.ts`), so a link works
the same in the export, as `#/<tab>/…`. A new tab scrolls to its top and puts
focus on its title; a link to a section scrolls there.

**The figures.** They are git-ignored, so a fresh clone has none. The page
(`views/Docs.tsx`) asks the server for them when it opens (`POST /docs-figures`,
from Dyno's own page only), shows "Building the figures" with the build's last
line and the time so far, and loads the tabs (`views/DocsContent.tsx`, which
import them) only when `GET /docs-figures` says ready, so no tab ever imports a
file that isn't there. If the build fails (or is refused while a measurement runs
or waits, with no figures to fall back on), the page says why, offers "Try again"
(which builds again) and names the command to run by hand,
`node scripts/handbookData.mjs`.

**Figures that aren't current (CS-1774).** When a measurement runs or waits
for a quiet machine, the server doesn't rebuild the figures; it serves the ones
it has, and says so (`ready` with `stale`: the day they were built, and whether
a build is held). The page shows its tabs as usual and puts one notice at the
top of the content column, inside the handbook page's own padding and as wide as
its reading column, never above the page or under the rail: "The figures are
from an earlier build", the build's day and time (UTC), and that a measurement
is running or waiting, so the page rebuilds them by itself when it ends. The
page keeps asking (every five seconds, while it is open), and each answer looks
at `dyno status` again, so when the measurement ends the server rebuilds the
figures at once. The notice then reads "Updating the figures" (tabs stay put,
no control), and goes when the build is done, without a reload. "Rebuild now"
is in the notice only when a build is allowed and none runs: the short moment
before the automatic rebuild, and after a failed one. A failed rebuild never
takes the page away, because the figures in use still serve: the notice names
the failure and offers the control. The notice is a status, not an alert: the
page works under it. It wraps at 380 px, and its control drops below the text.

**The export.** Built by the server on request (`POST /docs-export`, polled
until it's done), one at a time, refused (503, with the reason shown) while
`dyno status` says busy or waiting-for-quiet, at `nice -n 5`; and by
`dyno docs export` for a program. A page built with `--skip-check` goes to
`handbook/dist/unchecked/` and is never offered. The
figures are regenerated first, the page is built and then `hitld publish check`
runs on it; a page that fails is deleted and the failure is shown. A finished
page downloads from the Docs page. The page is for outside readers, so it
holds nothing private, and the button says what it did.

**The live viewer.** Overview's "See it run" is Dyno's own viewer host
(`views/viewerHost.ts`) on one sample model, in `views/DocsViewer.tsx`: it makes no
GPU device until the reader presses "Run the viewer", needs no ion token (the host's
`ion: false`), and is destroyed when the page goes. In the export that section is a
capture and how to run Dyno. A path that names no topic shows "No topic named …" with the way back, and leaves
the address as it is. Per-item handbook
fragments (CS-1411) come after, inside this page.

**Styles.** The handbook's stylesheets are scoped under `.docs-root`
(`scripts/build/postcssScopeCss.mjs`), so they can't change Dyno's pages and
Dyno's can't change theirs. The page follows Dyno's theme: both themes, since the
handbook's colors are StrataKit tokens.

## Page anatomy

Every view renders through `Page` (views/common.tsx):

1. **Header**: title (`headline-sm`, an `<h1>`), one sentence on what
   the page answers (`body-md`, secondary text), primary actions on the
   right. No more than one sentence; details go in a `Help` popover.
2. **Toolbar** (optional): filters and pickers in one row, left to
   right in the order people choose them; the main choice first.
3. **Content**: sections with a `subtitle-md` heading (`<h2>`),
   `--stratakit-space-600` apart. Cards (`Card` with `variant="outlined"`)
   only for repeated items (scenes, Lab pages, alerts).

Density: StrataKit's compact sizes; 24 px page padding; tables with
`size="small"`. Long explanations never sit above content people came
to see.

## Copy

- Sentence case everywhere (titles, buttons, columns, menu items).
- Buttons say what they do: "Run", "Compare runs", "Approve image",
  not "OK", "Go", "Submit".
- Ratios read as words: "1.5× faster", "12% less memory", "no
  change", via `formatChange()` (lower-is-better aware), with the raw
  ratio in a tooltip. Not "▼ ×0.67".
- Numbers: units always, tabular figures, no more precision than the
  noise (2 significant digits for ratios, ms to 0.1 below 10 ms).
- Dates: "Oct 31, 18:49" in lists; ISO in tooltips.
- Empty states say what is missing and the one thing to do next, with
  the command or button: "No alerts yet. Alerts need about six runs of a
  scene."
- Errors say what failed and what to try.
- No exclamation marks, no "simply", no "please".

## Components (StrataKit)

- Pickers: MUI `Select` in a `FormControl` with a visible label
  (`Choice` in common.tsx). Two to four exclusive options: MUI
  `ToggleButtonGroup` (exclusive). On/off: `Switch` for settings that
  apply at once, `Checkbox` in lists.
- Multi-select of a few options (metrics, statuses): a non-exclusive
  `ToggleButtonGroup` (`Chips`); StrataKit's `Chip` has no selected state.
- Status: MUI `Badge` with `variant="inline"` and color `success`,
  `warning`, `error`, `info` or `secondary`, always with a word (never
  color alone). `Chip` takes no color in StrataKit.
- Messages: MUI `Alert` (inline), `Snackbar` (after an action: "Saved").
- Icons: `Icon` from `@stratakit/mui` with `@stratakit/icons`; nothing
  else.
- Styling: props first; then a class with StrataKit tokens
  (`--stratakit-space-*` (50 to 1000: 2 to 40 px), `--stratakit-color-*`, `--stratakit-font-size-*` (semantic: `body-md`, `caption-lg`, …));
  never `sx`, never hard-coded colors except the validated chart palette
  and the 3D viewport's HUD.

## Live engines (a scene's live view, the Viewer)

- **Inspector**: every engine view carries the inspector
  (`widgets/inspector.ts`) over it, collapsed to one line; 1.x and 2.0
  show the same panel through `Inspectable`.
- **Credits**: each engine's credits sit in its own view, bottom left,
  as 1.x shows them (required notices on screen, the rest behind Data
  attribution).
- **Timings**: the live view says up front that its timings don't compare
  (both engines share the machine) and links measured results; the
  Viewer runs one engine at a time.
- **The Viewer follows StrataKit's app layout** (its sandbox) instead of
  the page anatomy above: a docked panel on the left headed by what is
  loaded (with Open content and the engine), then a Settings subheader
  and accordion groups; the canvas an elevated card (16 px radius,
  `shadow-surface-xl`) with a solid `unstable_Toolbar` of ghost bricks
  `IconButton`s top left (toggles use `active`), the inspector top
  right, full screen alone bottom right. A panel's controls live in its
  own header (Hide panel); folded, a rail at the same edge brings it
  back. Settings an engine can't do stay visible, disabled, with why.
- **Icons on the canvas** must not look alike: re-center frames content,
  map is the overview inset, window-expand and window-collapse are full
  screen.

## Charts

Charts are the SVG strings `charts.mjs` builds (the CLI's reports share
them), hosted by `Chart`. Their surfaces and ink map to StrataKit tokens
(dyno.css); data colors stay on the validated categorical palette
(1.x blue, 2.0 orange, …), the same in every view.

## A measurement's states (CS-1732)

A measurement is `waiting-for-quiet` (other work keeps the machine busy),
`queued` (behind another of Dyno's measurements), `waiting-for-lock`,
`running`, and then `done`, `failed` or `canceled`.

`waiting-for-lock` is the stretch between leaving the quiet wait and
holding the benchmark run lock. The worker sets it when the quiet rule
lets the measurement start. The command it spawns (`suite run`, `images`,
`coldstart`, `tests` or `workapi`) works out its identity, then takes the run lock
in `takeLock` (`commands/suite.mjs`), and another run may hold the lock
for a long time. Once it holds the lock, the command marks the
measurement `running` (`markMeasurementRunning` in `commands/measure.mjs`),
and `started` is that moment. The record also keeps
`waiting_for_lock_since` (when the worker set `waiting-for-lock`) and
`lock_wait_s` (whole seconds from that to `started`), and the completion
record carries both, so the wait for the lock is not lost when `started`
moves to the start of measuring. `duration_s` counts from `started`, and a
running measurement's `for_seconds` counts from it too, so `for_seconds`
restarts at zero when the state flips to `running`; before that it counts
from `requested`. If marking the record `running` fails, the command tries
once more; if that fails too, it says so in its output and the record keeps
`mark_running_error`, so a reader knows the state is not to be trusted. So `running` means it measures, and
anything that must run during a measurement, such as a load generator,
waits for `running`, never for a state that comes earlier. `lab` takes no
run lock, so a lab measurement reads `running` as it starts, and the fake
target's `--fake-lock-wait` is refused for it.

Only one measurement at a time is past the quiet wait: the gate holds a
measurement back while another reads `waiting-for-lock` or `running`.
`markMeasurementRunning` also waits, up to ten seconds, while another
record still reads `running`, which is the lock's last holder whose
worker hasn't written its end yet, so two measurements never read
`running` together.

Where the command finds its record, and what ends a stalled one (CS-1757).
A run isolates its own `DYNO_STATE` (an empty temporary folder, so the
servers it starts find no saved ion token) before it takes the run lock,
so the command can't find its record by `DYNO_STATE`. The worker passes the
folder it wrote the record in as `DYNO_MEASUREMENT_STORE`, and
`markMeasurementRunning` and `recordMarkRunningError` read that first, from
any worktree. The command also ends when its command does:
`bench/dyno.mjs` exits as soon as `cli()` returns when `DYNO_MEASUREMENT` is
set. A run that failed after its servers were listening used to stay up
holding the run lock, with its error unread: the worker reads the command's
JSON answer from a pipe only once the process ends. Last, the worker
(`superviseCommand`) stops a command that prints nothing, on stdout or
stderr, for 2 hours (`DYNO_MEASURE_STALL_S` sets the seconds; 0 turns it off). The
bound outlasts the longest silent phase a kind allows: a snapshot build
(30 minutes, output piped) followed by a Vitest repetition (60 minutes, no
output), 90 minutes, plus a 30-minute margin, so a run under load is never
killed. A stall stops the command's whole process group, which the command
leads (it is spawned `detached`, and a cancel of the worker is passed on to
it), so a browser, the servers or Vitest's workers aren't left holding the
GPU or a port: SIGTERM, which frees the run lock, then SIGKILL ten seconds
later.
The measurement ends `failed`, with `error` in its record and a `failed:`
line in its log.

`dyno status` keeps its three top-level states (`busy`, `waiting-for-quiet`,
`quiet`). The new state shows in each `waiting` entry's `state`, in the
text view, in `dyno measure status`, in `capabilities`
(`measurement_states`) and in the record. While another run holds the lock, the top-level state
is `busy` because of that holder, whose run is the current one; the
measurement that waits for the lock only appears in `waiting`. The event log's completion record is written when
a measurement ends, so it carries `started` (when it began to measure) and no
intermediate state.

## Results, retention and what a suite costs (CS-1748)

**The JSON's version.** Every command prints `api_version` (`API_VERSION` in
`commands/dispatch.mjs`, 1). Adding a field keeps it. Removing, renaming or
retyping one raises it. CS-1748 only added fields, so it stays at 1.

**A result.** The command line's word for a measurement's outcome is
_result_, and its stable name is the _result ID_: the run's ID
(`<stamp>-<machine>`), unchanged. The old word stays where it was and gains
the new one beside it, so nothing renamed: `dyno results` lists what
`dyno runs` lists (`runs` is the old name and does the same, `dyno show`
and `dyno pin` are as they were); `result show` prints `run` and, the same
object, `result`; each carries `result_id` next to `id`; the lists print
`results` next to `runs`; and a completion record, `measure status` and
`suite run --json` print `result_id` next to `run_id`. The files in the store
keep their names and formats (`<id>.summary.json`, `events/<device>/`): the
word changed in the command line, not on disk.

**Controller and target.** A result names `controller` (the machine that
drove the measurement) and `target_machine` (the machine measured). Both are
opaque strings that Dyno chooses, short words, never a host name or a user
name. Today one machine does both, so both are the result's machine alias.
A record that names them says so (a short word, else ignored), and a result
that names no machine says `unknown`. They are read, never written into a
run's record, so the record's format is unchanged. A remote-driven
measurement and a farm fill them in; a per-device shard of results is keyed
by them.

**Retention.** The rule is data, in the store's settings: `retention.json`
in Dyno's state folder, beside the default label.

```json
{ "format": 1, "keep_days": 365, "keep": ["pinned", "cited"] }
```

With no file, results are kept without a time limit (`keep_days` is null),
and nothing prunes by itself: the owner retains everything for now, and a
prune is a command someone runs (CS-736's `dyno storage prune`, which the
owner turns on). With a limit, a result older than `keep_days` may be pruned
unless `keep` protects it. `keep` names the reasons that always keep a
result: `pinned`, and `cited` (a study cites or attaches it, on any local
branch, which is what `studyRuns` reads). Both are in the default, so a
study's evidence and every pinned result stay. A malformed file is an error
that `result show` and `capabilities` report where the rule would be, never
a fall back to a rule that prunes. `planRetention` (`storage/retention.mjs`)
is the pure plan: which results are old enough and not protected. It
deletes nothing.

**A pruned result.** A prune writes one `pruned` event per result it removes
(`storage/events.mjs`, subject the result ID, value `{ reason }`, `at` the
date), from the pruning device, and writes it when the result is deleted,
never before. It syncs like a pin, so every device sees it. A reader that
doesn't know the kind skips the event. `result show` on a pruned ID prints
`status: "pruned"` with `pruned: { pruned_at, reason, device }` and nothing
else of the result, and says so in words; `dyno show` says the same; an ID
the store never held is still an error. A result that is kept prints
`status: "kept"` and `retention`: the rule in words, its `keep_days` and
`keep`, whether it is `automatic` (never), and `prunable_after`, the date
from which it may be pruned unless pinned or cited (null without a limit).

**What a suite costs.** `capabilities --json` prints `suites`, one entry per
measurement kind (`suite`, `images`, `coldstart`, `tests`, `lab`):
`estimated_duration_s` and `cost`, `{ machine_time_s, exclusive, lock, gpu,
needs_quiet }`. The estimate is the median running time (`duration_s`: from
the start under the run lock to the end) of the kind's latest 20 finished
measurements on record (`suiteEstimates`, `suiteCosts.mjs`), with `basis`
giving how many and the shortest and longest, since a suite's time moves with
its scenes, tier and engines. A kind with none on record says `"unknown"`,
never a default. The waits before a measurement starts (a quiet machine, a
queue, the run lock) aren't in it: they depend on the machine's other work.
`exclusive` is true for every kind (one measurement at a time, and heavy
work waits while it runs), `lock` is `benchmark` for the kinds that take the
run lock and null for `lab`, `gpu` says it draws (take the `gpu` lock for it),
and `needs_quiet` is true for every kind. `--fake` reads the fake target's
simulated measurements, so its estimates are deterministic: unknown until a
fake measurement finishes, then its simulated time.

## Commands around a measurement (CS-1747)

A program that asks Dyno for measurements shouldn't have to poll, and a
machine-wide lock around a measurement shouldn't depend on which door it
came through. The owner can set three commands in Dyno's local
configuration; Dyno runs them and stays the authority for reservation.

- **Where.** `hooks.json` in the target's store folder (`DYNO_STATE`, by
  default `~/.cesium-bench/dyno`; the fake target's is under `fake/`), outside
  the repository. The keys are `completion`, `before`, `after` (each an
  argument array: a program and its arguments) and `timeout_s` (60 by
  default, per command). Dyno has no default command, and no checked-in file
  names one (AGENTS.md rule 7): they are values the owner sets, so the file is
  data the owner writes by hand. Because what it names runs as the owner, it
  is refused when it is a symbolic link, belongs to another user, or anyone
  but its owner can write it or the folder it is in. It is opened once and
  checked by its descriptor, so the file read is the file checked. It is
  still a place where a config file runs code: outside the repository, but
  any process running as the owner can write it.
- **No shell.** Each command is spawned directly (`spawnSync` with an
  argument array, `shell: false`). The measurement's handle is one more
  argument, last, so nothing a measurement carries is interpolated into a
  command line. It is also in `DYNO_HOOK_HANDLE`, and the hook's name in
  `DYNO_HOOK`. A hook never gets `DYNO_MEASUREMENT`, so a `dyno` command it
  runs isn't taken for a measurement's own command.
- **Its own process group.** Each command runs detached, in a group of its
  own. A signal to Dyno's group (`measure cancel`, Ctrl-C) doesn't reach a
  running after-command, and a command that outlasts `timeout_s` is killed
  with its whole group (SIGKILL), so nothing it started (a lock waiter run
  through npx, say) lives on to take a lock later.
- **Completion** runs once when a measurement ends, whether `done`, `failed`
  or `canceled`, after the record and its line in `events.jsonl` are written
  (so a caller that wakes on it finds the record). Its exit code, a timeout or
  a failure to start is kept in the record under `hooks.completion` and in
  `measure status`, and changes nothing about how the measurement ended. The
  completion record's fields are unchanged apart from `refused` (below).
- **Reservation.** `before` runs once the quiet rule has let a local
  measurement start and before its command does, so a lock is held for the
  measurement and not for its quiet wait. It is held through the command's
  wait for Dyno's own run lock too (`waiting-for-lock`), and a
  before-command that waits for its lock has to finish within `timeout_s`
  (60 s by default), so set `timeout_s` to cover the longest wait you
  accept. `after` runs when it ends, on every end: done, failed, canceled,
  or a worker that died (`reapLocal`). It runs once the before-command was
  tried, whatever it returned, so a lock it took partly is released. It
  runs once: only the process that creates `measurements/<handle>.released`
  runs it, so a worker and a cancel that end a measurement together don't
  both. Records are written to a file of their own and renamed into place,
  so no reader sees half of one.
- **A failed `before` refuses.** The measurement never starts: it ends
  `failed` with `refused: { code: "reservation-refused", message, exit_code }`
  in its record and completion record, and the next queued one goes on. A
  `hooks.json` with any problem (not JSON, a symbolic link, another user's,
  writable by others, a key of the wrong shape or an unknown one) fails
  closed: it refuses every measurement, whether or not it sets `before`,
  naming the file's trouble and never a command. A file set aside unread (a
  link, another user's, writable by others, not JSON) runs nothing else
  either; one with a key of the wrong shape still runs a well-formed `after`
  and `completion`. The problem is recorded.
- **Every door.** `measure start` (programs and the command line) goes through
  the worker above. The commands that measure when typed directly, `suite
run`, `images`, `coldstart`, `tests` and `lab`, run inside the same two
  reservation commands (`withReservation`), and so do the old entry points
  for them, `node bench/run.mjs` (`npm run bench`) and `node
bench/suite/cli.mjs run` (and its `images`, `coldstart`, `tests`). A failed
  before-command is exit 4 with the same `refused` reason (exit 1 from
  `cli.mjs`, as its other refusals). The after-command runs exactly once
  when the run ends or throws, and also when the process exits early or
  takes SIGINT or SIGTERM, which skip `finally`: listeners on `exit`,
  `SIGINT` and `SIGTERM` release, then the process exits 130 or 143 unless
  another listener (the run lock's) ends it. A direct run has no
  measurement record, so its hooks get a handle made for the run,
  `run-<time>-<hex>`, and no completion command runs for it. A command a
  worker started runs as it is, since its worker holds the reservation: that
  is, when `DYNO_MEASUREMENT` names a record that is `waiting-for-lock` or
  `running`. The variable alone isn't enough. The web
  interface starts no measurement today: it shows the command to run, which
  comes back through these same doors.
- **What is shown.** `dyno capabilities --json` has `hooks`:
  `completion_command`, `before_command` and `after_command`, each true or
  false, and `problem` when the file was set aside. Never a command or an
  argument. A record's `hooks` keeps each command's outcome (`ran`, `ok`,
  `exit_code`, `signal`, `timed_out`, `error`) and never the command or its
  output; what a command printed goes to the measurement's local log.
- **Fake.** The fake target reads `fake/hooks.json` and runs the commands as
  the local one does, at the simulated transitions (a before-command as a
  measurement leaves the queue, after and completion as it ends), so tests
  use a script of their own and no real reservation.

Not decided here: the farm (CS-407, CS-406). Dyno names no outside tool in
its code, text or tests: the caller is "a program that asks Dyno for
measurements".

## The quiet rule (CS-1179)

A queued measurement starts when the machine is quiet. `dyno status`
reports the figures the rule reads, and `machine.quiet_enough` gives its
answer. The code is `machineConditions` in `commands/status.mjs`. The
readers are `cpuSplit` and `gpuBusy` in `telemetry.mjs`.

**Why.** The one-minute load average counts every runnable thread at
every priority. On 2026-11-23, macOS's own indexing and media analysis
ran at background priority for hours and kept the load above its bar,
which held two measurements, the orchestrator's pause and the merge
gates. Background work runs mostly on the efficiency cores and yields to
foreground work. It still shares the GPU, memory bandwidth and thermal
headroom. So whether it may be ignored is a question for the noise test
below, not an assumption. Its first answer, provisional: not beyond a
level.

**Foreground and background CPU** (macOS). `ps -M -A` lists every
thread with its priority and its %CPU. It needs no extra privilege; the
kernel's own threads aren't listed. A thread at priority 4 or below
(Darwin's `MAXPRI_THROTTLE`: background quality of service and
throttled threads) is background. Every thread above it is foreground,
utility quality of service included, except the preemptible system
daemons' below. The kernel's own threads
(`kernel_task`) aren't in `ps -M -A`, so kernel CPU is in neither
figure; only the thermal check covers it. Each figure is the sum of its
threads' %CPU, in cores, and per core over all cores. A thread's %CPU is
the scheduler's average over the last few seconds. A background
thread's priority is raised for moments while a foreground thread waits
on it, so one reading jumps. The rule reads four times over a second
and a half and takes the mean.

**Preemptible system work (CS-1721).** macOS runs Photos and media
analysis and Spotlight's indexing whenever the machine is idle, and
takes the cores back for foreground work. Their threads often run at
default priority (`mediaanalysisd` showed PRI 31, NI 0, for two hours),
so the priority split above called them foreground, and a queued
measurement waited on them (the owner, 2026-11-24 about Spotlight, and
again about `mediaanalysisd`: "a preemptible process that shouldn't be
counted as load"). `status` now names a short list of system daemons,
`PREEMPTIBLE_DAEMONS` in `telemetry.mjs`: `mediaanalysisd`,
`photoanalysisd`, `corespotlightd`, `spotlightknowledged`, `mds`,
`mds_stores`, `mdworker`, `mdworker_shared`. `ps -M -A` shows each
thread's process command on the process's own line, so the reader knows
whose thread it is. A thread of those programs, at any priority, counts
as preemptible, in neither the foreground nor the background bar, and
never counts, whatever it uses (CS-1724 below). `machine.cpu` reports it
(`preemptible_cores`, `preemptible_per_core`, `preemptible_counted:
false`) and names the three largest
processes it left out (`preemptible_processes`: name, pid, cores, each the mean of the
readings), and `dyno status` prints that line, so a wait is never a
mystery.

**No cap (CS-1724, the owner's answer).** CS-1721 left the daemons out
with no ceiling: its review noted an indexer at several cores would
still read quiet. CS-1724 first added a cap, 1.5 cores in total, over
which the daemons' whole total counted on the foreground bar
(`DYNO_QUIET_PREEMPTIBLE`). The owner removed it (CS-1731, 2026-12-02):
"No cap: Preemptible daemons never count, whatever they use." So there is
no cap, no `DYNO_QUIET_PREEMPTIBLE` setting and no fifth quiet bar. A
daemon at several cores now never blocks a measurement, on the owner's
word, and a run taken then may read noisier. `dyno status` still names
the largest daemons it left out and how much they used
(`machine.cpu.preemptible_processes`, and a line in text), so a reader
sees what wasn't counted. Runs recorded while the cap existed carry a
`preemptible` bar in `quiet_bars`; readers take any bar by name, so those
records still read, and one that was raised still says "measured on a
busy machine".

_What the noise test says, and what it can't._ It was run to place a cap,
and it placed none. It stays here as what is known about the daemons'
cost, not as a bar. It is the same A/A comparison as the noise test
below, with a load that stands in for the daemons:
the same build (2.0 from this branch against 1.147.0), scenes
(nyc-buildings, aerometrex-sf), scenarios (cold orbit, uncapped
orbit), three repetitions, no reuse, no early stop, started through
`dyno measure start suite`. The stand-in is memory-streaming processes
(64 MB arrays) at default priority (PRI 31, nice 0, as the daemons show
in `ps`), started when its run began and stopped when it ended. The
first two arms ran at the normal bars. The last two ran with the
background bar off (`DYNO_QUIET_BACKGROUND=off`, the owner's word, see
"The background half" below), so the stand-in's own CPU and the system's background work
didn't hold the queue. Each arm takes about nine minutes when it has
the machine. The arms, in order:

| arm                  | run                                  |
| -------------------- | ------------------------------------ |
| no added load        | `2026-12-02T03-22-50-095Z-mac-apple` |
| one core             | `2026-12-02T03-31-24-263Z-mac-apple` |
| no added load, again | `2026-12-02T06-40-49-836Z-mac-apple` |
| three cores          | `2026-12-02T07-21-58-948Z-mac-apple` |

Reading them against the second no-load arm, which is the noise floor:

- The two no-load arms differ by themselves: CPU per frame +9 percent
  (geometric mean) on 1.147.0 and +37 percent on 2.0, with one of four
  pairs beyond noise on each (nyc-buildings uncapped orbit). Time to
  settle moved −27 percent on 2.0 between them, with no load added to
  either. That is the floor.
- One core, against the first no-load arm, moved CPU per frame +43
  percent on 1.147.0 and +79 percent on 2.0, in three of four pairs on
  each, and frame interval at the 95th percentile in the uncapped
  orbits. Against the second no-load arm it is +31 and +30 percent,
  with two of four pairs beyond noise on 1.x and one or two on 2.0:
  about the floor.
- Three cores, against the second no-load arm, moved CPU per frame +16
  percent on 1.147.0 and +19 percent on 2.0, with one or two of four
  pairs beyond noise, and time to settle +8 and +10 percent: inside the
  floor, and no more than one core's. Against the first no-load arm it
  is +27 and +63 percent. Which no-load arm the load is compared with
  changes the answer, and that is the point: the machine's two no-load
  runs drift by as much as the load did.

So these runs don't place a level at which the stand-in clearly moves
results. They show a floor of tens of percent on CPU per frame, and one and
three cores of the stand-in at or just above it. Read with the rest:

- The owner's Mac showed about one core of these daemons as normal
  (2026-12-01), and about two cores of Spotlight's re-index after the
  2026-12-02 reboot.
- CS-1179 found about 2.3 to 3.4 cores of background-priority streaming
  (0.29 to 0.42 per core) made time to settle longer and noisier. The
  three-core arm here, at default priority, didn't clearly do more than
  the floor.
- The stand-in is an ordinary process, free to run on the performance
  cores. macOS clamps the real daemons toward the efficiency cores, so
  the stand-in probably overstates what they cost. Nothing readable
  without root says how far (`taskinfo` refuses; see "Why a list").
- Each arm ran once. A repeated, interleaved test at several levels
  would say more. Until then, a measurement taken while a daemon runs at
  several cores is of unknown extra noise, and its record's
  `machine_at_start` and the named line in `dyno status` are where to
  look.

A half-core arm was queued and cancelled: below levels that show nothing
beyond the floor, it could not say more.

_What these runs say about leaving the daemons off the background bar._
The runs with the bar off (the second no-load arm and the three-core arm)
ran as usual. The two no-load arms differ from each other by 9 to 37
percent in CPU per frame, so the floor is too wide for these runs to say
whether turning the bar off added noise, either way. The test
did not run the stand-in at background priority, so it doesn't check
CS-1179's result for that case; it says only that three cores at default
priority don't clearly move results beyond the floor.

_Why a list._ What macOS knows about a process (its quality of service,
a clamp to the efficiency cores, its taskpolicy) is readable from
another process only with `taskinfo` (refuses without root) or a
`proc_pidinfo` call on its task, which Node can't make without a native
helper. `ps` shows none of them: the flags are the same for every
process, and the nice value is 0 for these daemons. launchd's
`ProcessType` doesn't separate them either (`mediaanalysisd` is
Adaptive, `photoanalysisd` and `mds` Interactive). Their threads'
priority moves with what they do (31 in the incident, 20 when read
later). The program name is the one signal that stays put. A program
counts only when its path starts in `/System/`, `/usr/libexec/` or
`/usr/sbin/`, so a build of ours that shares a name still counts as
foreground. The list is short on purpose. A daemon that isn't on it
counts as before, and the `preemptible_processes` line is where to see
the next one.

_The background half (the owner, 2026-12-02, CS-1724)._ CS-1721 first
left the daemons' threads at priority 4 and below on the background bar.
On 2026-12-02, after a reboot, Spotlight's re-index ran `mdworker` and
`mdworker_shared` at about two cores at background priority and held
measurements, and the owner answered "Stop counting them", then, on
whether to cap them, "No cap: Preemptible daemons never count, whatever
they use." So the daemons count on neither bar, at any priority and at
any level. CS-1179's finding is unchanged for any other
background-priority work: a thread at priority 4 or below that isn't one
of these daemons counts against `DYNO_QUIET_BACKGROUND`. A real
foreground process still counts. Whether background-priority load counts
at all, and the GPU bar, are still the noise test's question, not this
one's. On Linux and Windows nothing is read: the CPU isn't split by
priority (Linux: the load average decides; Windows: the CPU isn't
checked), so nothing is excluded.

**The GPU's busy share** (macOS). `ioreg -r -d 1 -c IOAccelerator`
gives each accelerator's `PerformanceStatistics`. The rule reads its
"Device Utilization %", the highest if there are several, with no sudo.
It is the driver's own short-window figure, and it is averaged over the
same four readings. A busy GPU counts against quiet on its own bar: a
measurement shares the GPU with every app on the machine. The 15 percent
bar is untested: no noise test has placed it. Nothing caps a
measurement's wait for it, so a display or an app that holds the GPU
above the bar keeps a queued measurement waiting. The `DYNO_QUIET_*`
settings are fixed when the measurement's worker starts, so the way out
is to cancel the measurement and request it again with a higher bar.

While a measurement runs, `dyno status` takes one reading instead of
four, so status calls don't add bursts of `ps` and `ioreg` inside it.

**The rule.** The machine is quiet when foreground CPU per core is below
`DYNO_QUIET_FOREGROUND` (0.2 by default), background CPU per core is
below `DYNO_QUIET_BACKGROUND` (0.2 by default), and the GPU's busy share
is below `DYNO_QUIET_GPU` (15 percent by default), on AC power, with no
thermal limit. The preemptible daemons count on neither CPU bar, at any
level. Background CPU has a separate bar that counts only
threads at priority 4 and below, because the noise test below suggests
that heavy background work moves results. The test's result is
provisional, and so is this bar. `DYNO_QUIET_BACKGROUND=off` reports
background CPU without counting it. The load average is still reported,
with `counted: false`.

**The noise test** (2026-11-24). The same A/A comparison ran twice, from
this branch, on the same build (2.0 at `84da2849ac` against 1.147.0),
with the same two scenes (nyc-buildings, aerometrex-sf), two scenarios
(cold orbit, uncapped orbit), three repetitions, no reuse and no early
stop. Run `2026-11-24T05-48-33-418Z-mac-apple` had no added background
work, only the system's own: about one core at its start. Run
`2026-11-24T06-13-01-911Z-mac-apple` added four processes streaming
arrays larger than the caches at background priority (`taskpolicy -b`,
priority 4). They ran for the whole measurement and used a little over
two cores in a check partway through, and about 0.42 per core in the
run's own record at its start. Comparing the two runs with `dyno suite
compare`:

- Time to settle moved beyond its noise on both engines. On 2.0 it got
  longer in three of the four scene and scenario pairs, by about a
  quarter in the geometric mean. On 1.x it got longer in all four, and
  the geometric mean more than doubled. Without the load, the spreads
  ran from a few percent to about a third of the median. With it, five
  of the eight pairs' spreads grew past three quarters of the median,
  up to more than three times it.
- CPU and GPU time per frame made no clear change that the load
  explains. Uncapped orbit is noisy in both runs, so most pairs show no
  clear change. The pairs that did move went both ways. Cold orbit on
  nyc-buildings was faster in the run with the load, on both engines.
  That run also started with less foreground work, so the difference
  isn't background work's.

The finding is plausible, not settled:

- Each arm ran once, 25 minutes apart. "Beyond its noise" rests on the
  spread within each run, not on repeated arms.
- The arms started under different conditions. The arm without added
  load started with foreground CPU near 0.18 per core and the GPU near
  11 percent. The arm with it started near 0.04 per core and 1 percent.
  That confound runs against the finding (the loaded arm had the quieter
  foreground and GPU), but it is a confound all the same.
- The level that moved results was between about 0.29 and 0.42 per
  core of background CPU (the check partway through and the run's
  record at its start). The level that left results alone, about 0.12
  per core, comes from one run that started with foreground CPU just
  under its bar. No run had no background work at all.

So background work is counted, provisionally, at 0.2 per core: between
the two levels. The incident that started this, about one core of
indexing and media analysis, passes that bar. Three cores of indexing
doesn't. The bar stays provisional until a repeated, interleaved noise
test at several background levels, with cold-start measurements too,
places it.

**Other platforms.** Where the CPU can't be split by priority (Linux
today), the load average per core decides against `DYNO_QUIET_LOAD`
(0.3), as before. `cpu.read` is null and `cpu.note` says so. Windows has
no load average, so its CPU isn't checked, and the note says that too.
The GPU's busy share is read on macOS only. Elsewhere `gpu.note` says it
isn't read, and it doesn't count.

**What is kept.** A measurement's record keeps the figures the rule read
when it let the measurement start (`machine_at_start` in the measure
store). A run's record keeps foreground and background CPU and the
GPU's busy share in `environment.machineState`, beside the load
average, so a later reader can see what ran beside a result.

**Loosened bars are recorded and stated (CS-1410).** Every run records
the bars it ran under (`quietBars` in its result and summary): for each
of foreground CPU, background CPU, the GPU and the load, its value (null:
off), its default, the setting that moved it (`default`, or the name of
the `DYNO_QUIET_*` setting) and whether it is above its default. A
measurement's record in the measure store keeps the same (`quiet_bars`),
read from the environment its worker inherits. When any bar is above its
default, the run's `busyMachine` says "measured on a busy machine" with
the loosened bars, their defaults and their settings, and the words
appear in the command line, in `dyno result show` (beside the verdict and
inside it), in the completion record, in Dyno's views (a badge beside
validity) and in the HTML report. The owner chose loosened bars for
cold starts over a drain window or a scheduled one (CS-1408), so the
numbers are kept and marked. Dyno's own first-frame budget follows the
same line (the owner, 2026-11-25, "Warn, don't stop"): under the default
bars an over-budget cold start stops the run (exit 1); under loosened
bars it is recorded as a warning (`coldStart.budgetCheck`), the run still
measures and ends (exit 0), and its verdict says it was measured on a busy
machine. The cold start's own wait (`--quiet`, a CPU percentage) is a
separate setting and isn't one of these bars.

**The cold start's per-load check follows the same preemptible rule
(CS-1742).** Before each load, the cold start waits until the whole
machine's CPU share over a second is under `--quiet` (25 percent by
default). That share leaves out the preemptible daemons: it takes
`cpuSplit()`'s preemptible cores (the one classifier above, in
`telemetry.mjs`; the cold start keeps no list of its own) off the window's
busy share, never below 0, at any level (CS-1731). The first CS-1218 run
had ten loads and none valid, because Spotlight's `corespotlightd` at
about 1.6 cores kept the check above its bar. Each load's record keeps the
figure that was compared (`background.cpuPercent`), the same window with
the daemons (`cpuPercentAll`) and the largest daemons it left out
(`preemptible`, name, pid and cores). The log line for a load and the
reason on a load that stayed busy name them. Where the CPU can't be split
(not macOS), nothing is taken out. The load average and total CPU read
elsewhere in Dyno are reports, or the queue's own fallback where there are
no such daemons, so they stay as they are.

**Gates.** `dyno status --exit-code` exits 4 while a measurement runs or
waits and 0 when none does, so a script can gate heavy work on the exit
code alone. A waiting measurement starts as soon as the rule says quiet,
so the gates unblock when the measurement ends.

## Analysis commands (CS-773)

`dyno analysis compare`, `trend` and `bisect` give a program the verdicts
that Dyno's Compare and Trends pages give a person. They read run summaries
only (`bench/suite/commands/analysis.mjs`), need no GPU, and print one JSON
object each with `--json` (`api_version`, `command`, `ok`, as CS-721 sets).
Measured values stay in the store: a verdict carries a ratio, an interval
and a noise share, and the medians appear only with `--values`.

**What a verdict says.** Every metric the alerts watch is lower-is-better, so
"faster" is a lower value and "slower" a higher one. A cell (one scene and
scenario) is called only when a 95 percent bootstrap interval of the ratio of
medians, taken over each run's own repetitions, excludes 1 and the change is
at least 3 percent (`--min-change`, the alerts' threshold). Otherwise it is
"can't tell", with its reason: fewer than 3 repetitions, a zero baseline, an
interval that spans 1, or a change under the threshold. A metric's verdict
adds "mixed" when some scenes are faster and others slower. That interval is
noise inside one run: precision. Agreement between two runs is not accuracy,
two runs can share the same error, and drift between sessions is not in the
interval. "Can't tell" never means "the same", and the output's `caveat` says
so.

**Devices.** `compare` refuses runs from different devices (exit 4, naming
both), the rule CS-738 sets for the Compare page. Runs with device IDs are
the same device when the IDs agree. A run with no ID (a machine that isn't
enrolled, or a run from before devices) is matched on alias, class and
hardware, and the output says "same device by alias", since two identical
machines can't be told apart that way. A run that records no device can't be
placed and is refused. `trend` keeps a series per device, scene and scenario,
setup and configuration family, and never mixes devices. `compare` notes, and
does not refuse, runs with warnings, runs measured under loosened quiet bars
and runs whose configurations differ. A loosened bar also shows in
`trust.loosened_bars` (with `by_run`) and as "(busy machine)" in each text
verdict. The owner ruled on 2026-12-05 that the GPU quiet bar counts for
measurements; until CS-1917 lands nobody loosens it, so the flag is for older
runs. The raw `hardware` string prints only with `--values`, as in `trend`.

**Trend.** The series are baseline runs by default (`--purpose dev|all` adds
the rest), oldest first, the newest 100 each. A series with fewer than 6 runs
reports `too-few-runs` and no change points. Otherwise it uses
`changepoints.mjs`, the code `dyno suite alerts` uses, and reports each
change point of at least 3 percent with the runs on either side, the ratio of
the two sides' medians with its interval, and the permutation p. The p decides
a change point, with the 3 percent floor. The interval is reported with a
`separated` flag but does not decide: `suite alerts` uses the same rule, and an
interval over a few per-run medians on each side is wide enough to drop real
shifts. Runs with warnings or loosened quiet bars stay in the series; each
series counts them in `trust` and says so in its text.

**Bisect.** `dyno analysis bisect` is automatic bisection, which is CS-325.
Until that lands, it prints what CS-325 needs (an alert or a metric, scene and
commit range; snapshots; measurements through `dyno measure start`; a verdict
per step from `compare`; a rule for a range that never separates) and exits 3,
naming CS-325.

**The fake target.** With `--fake`, the commands read the fake target's
finished measurements as one-metric runs on one device, so a program can test
its calls without a store.

## Lab verdicts (CS-983)

Every Lab parity suite (`parity/`: `parity`, `models`, `tileset`, `selection`,
`globe`, `imagery`, `heights`, `lod`, `translucency`, `customShader`, `tracks`,
`strokes`, `rayIds`) gives a verdict, so `dyno lab` exits 1 when one fails. The
owner chose both sources of a pass (CS-979 C): the design's limits, and no
regression against the last accepted run.

- **Where.** `labVerdict.mjs` reads the rows the page returned, in Node, after
  the run. A page's own `pass` stays an input. `labBuild.mjs` records the build.
  The tables of limits and tolerances are `PARITY_SPECS`; each limit names the
  line of `docs/design/parity.md` it comes from.
- **A row fails** when the page failed it (`pass: false`, or a `status` that
  isn't `ok`, as an error row's is), when a value breaks a design limit
  (FLIP mean 0.05 and p95 0.2, Jaccard 0.99; a value the row lacks counts as
  not measured), or when a value is worse than the same row in the last
  accepted run by more than the suite's tolerance. A row the page marks
  translucent is judged against 2.0's own reference, so the FLIP limits
  against 1.x skip it.
- **A suite fails** when any row does, when it returned no rows or only
  skipped ones, when it threw, or when its page logged a lost GPU device or
  crashed while it ran. It never reports "ran".
- **Accepted.** A run whose verdict for the suite was `pass`, on the same
  renderer class (the adapter's vendor and architecture), built from a clean
  tree with a named commit. A failing or dirty run never becomes the baseline,
  and a run from another class is never compared. A class with an empty or
  unknown part fails every suite. With no accepted run, only the design's limits
  apply, and the output says so and names the nearest class that has one. A row
  the baseline had and the run lacks fails. A page that returns an object (as
  `rayIds` does) names its rows with `rows` in its spec.
- **The result file** records `build` (the commit, a dirty flag, the renderer
  and its class) and `verdicts` (a suite's `pass`, its rows' `pass` and
  reasons, and the baseline file). A run served from a server the runner
  didn't start (`--url`) has a null commit and dirty flag: it can't know them.
- **Output.** One line per suite, then a `FAIL` line per failing row with the
  value, the limit or the old value, and where the design says it. `--json`
  carries `verdicts` and `build`.
