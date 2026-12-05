# The engine handbook: design and upkeep

## Story and audience

One document about the CesiumJS 2.0 WebGPU engine, for two groups: stakeholders
deciding what gets built, and the 1.x team who will need to know how it differs.
It describes the engine as an embeddable rendering core whose host application
can supply its own services. Anything about the roadmap beyond the plans in
this repository needs the owner's agreement first.

Its promise is that nothing in it pretends. Each tab says how far it goes, each
figure says where it came from and when, each outside fact links to its source
with the date it was read, and where sources disagree the page says so.

## What it's built on

Two homes for one set of tabs, on Dyno's stack (React and StrataKit: `Root`,
`unstable_NavigationList`, `Tabs`, MUI's tables, fields and icon buttons, all themed):

- **Dyno's Docs page** (CS-1145) is where the handbook lives: `#/docs/<tab>` in
  Dyno's rail, drawn by `bench/suite/views/Docs.tsx`. Its frame, layout and the
  rules for its design are in `bench/suite/DESIGN.md`, "Docs".
- **The export** is the same tabs as one self-contained HTML file, on demand, for
  readers outside Dyno. `handbook/index.html`, `handbook/src/main.tsx` and
  `handbook/vite.config.ts` are only its entry and build; nothing serves or
  builds them unless someone exports.

The tabs are listed once, in `src/registry.ts`, and both homes read it. They don't
know which home they are in: `src/nav.ts` holds the address base (`#/docs/` in
Dyno, `#/` in the export), and every link, section scroll and API reference route
goes through it (`docsHref`, `docsSegments`). Write a link as
`href={docsHref("transform-graph")}`, never `href="#/transform-graph"`. The page
that hosts the tabs picks its base first (`src/dynoBase.ts` for Dyno).

The handbook's stylesheets were written for a page of their own. In Dyno, a
PostCSS step (`scripts/build/postcssScopeCss.mjs`, set in the root `vite.config.ts`)
puts every selector from `handbook/src/` under `.docs-root`, and `html`, `body` and
`:root` become `:where(.docs-root)`, so nothing reaches Dyno's styles and Dyno's own
rules still win. The export isn't scoped. A tab's styles go in the handbook's
stylesheets as before. The export has no router: the hash is the tab
(`#/transform-graph`), so a link goes straight to a tab. In Dyno the router's
`/docs/$` route carries the same path.

## Where the content comes from

`scripts/handbookContent.mjs` is a plain module: `readHandbookContent({ root,
env })` returns the projects' states, the pinned runs and each tab's header, as
data, with no build and no bundler. `scripts/handbookData.mjs` calls it and writes
`handbook/generated/data.json` (and `reference.json`, and the font), which the tabs
import. Dyno's server (`scripts/vitePluginDocs.ts`) runs it when the Docs page asks
for the figures (`POST /docs-figures`), which is the first visit to the Docs page, and
never when it starts, so a server that only measures builds nothing. It runs under
`nice -n 5`: in full (with the library build) when a checkout has no
`generated/data.json` yet, and without the library build after that. While `dyno
status` says a measurement runs or waits it uses the figures it has, and the page
says they are from an earlier build (with its date) and rebuilds them by itself
when the measurement ends; with none to use, it fails and says why. The figures
are git-ignored, so a fresh clone has none: the Docs page
(`bench/suite/views/Docs.tsx`) shows "Building the figures" with the build's last
line until `GET /docs-figures` says ready, and only then loads the tabs
(`DocsContent.tsx`), which import `data.json`. So the page never sees a missing
file, and a failed build shows its reason, "Try again" and the command to run by
hand (`node scripts/handbookData.mjs`). The readers of checked-in text take LF
or CRLF (git for Windows checks out CRLF), and the font only the export needs is
provided after `data.json` is written: a failed fetch is a warning
(`--require-font`, which the export passes, makes it an error). Otherwise the
figures rebuild when they are stale and no measurement runs or waits, and not
otherwise until the server restarts; `npm run handbook:data` regenerates them in
full, and the export regenerates them in full too.

## Handing it out

`npx @cesium/dyno docs export` (or the Docs page's "Export one page") writes one
file to hand out: `handbook/dist/cesium-2.0-handbook-<date>-<commit>.html`, or
`-dirty` when the engine or the handbook has uncommitted changes. It opens from disk
with no server, and the page itself uses no WebGPU. Export from a clean commit for anything that leaves the team.

The export runs three steps and deletes the page if any fails: it regenerates the
figures, builds the one file (which refuses a page that holds a secret, this
machine's home directory or an image it needs beside it), and runs
`hitld publish check` on it, which refuses a file that holds a term from the
private list. `--skip-check` leaves out the last, for CI, where hitld's list isn't;
a page that is handed out is always checked. The handbook's own rule stays:
nothing in it about markets, buyers, products or prototypes outside this repository.

Everything is inside the file: scripts, styles, diagrams, data, the capture and the font. Only
links to sources use the network, when someone follows them. Its figures are
fixed when it's built, and each page's footer and a
`<meta name="cesium-handbook-build">` tag give the build date and commit.

The font is the one thing fetched at build time: Inter 4.1, pinned by SHA-256 in
`scripts/handbookData.mjs` and kept in the setup store, never in the repository.
Adding it first stops StrataKit's `Root` from requesting it from its usual host.
In Dyno the page uses Dyno's own `Root` and font.

The build fails, naming the source and never the value, if the page holds a value
from an env file (this checkout's or the main checkout's), anything shaped like
an access token, or this machine's home directory. No env file is loaded into the
build at all (`envDir: false`).

`BENCH_RESULTS_DIR` points the build at another `bench/results`, as a worktree has
only the committed runs.

## Seeing it run

Overview's "See it run" depends on where the tabs are. In Dyno's Docs page the host
hands in a live viewer (`src/hostSlots.ts`; `bench/suite/views/DocsViewer.tsx`):
Dyno's own viewer host on one sample model, with no ion token and no network, made
only when the reader presses "Run the viewer" and torn down when they leave. A lost
device stops it with the reason; it doesn't retry. The export has no engine, so the
section is one small capture of that viewer (`shots/live.webp`, 1280 × 512 px, the whole model, with no clock or credits, checked
by eye for a token or an account) and how to run Dyno from a clone: `npm run setup`,
then `npm run dev`. Recapture it if the viewer's look changes.
A recorded tour of the engine isn't part of the handbook (the owner, 2026-12-01).

## Devices without core WebGPU

Browser compatibility compares three ways to reach them, in `src/reach.tsx`. Its
work pieces are read from the code, by hand, so a change to the vertex stage, the
scene targets, depth reads or the kernels' list should update them. It holds no time
estimates or dates for the work. Its facts each say what kind of evidence they are,
and only pages re-opened and read are cited: search summaries don't count. Leave out
market sizes and anything about a particular customer's or company's plans.

## Why the API changes

Differences from 1.x opens with what each break is for, in `src/whyApi.tsx`, written
by hand from both sources. State 1.x's shapes as consequences of WebGL and of their
time, not faults. Each entry says where 2.0 still leaks. When a watched setting, a
public type or an API review decision changes, update its entry. Drop an entry if 1.x
gains a good answer.

## Layout

Twenty-six tabs don't fit a horizontal strip, so they're a grouped side list on a
desktop and a scrolling strip on a phone. In Dyno the list sits beside the page,
inside the rail's content area, and a "Skip the list of topics" button comes first
for a keyboard. A reading column of about 72 characters
holds the prose; tables and figures may run to 1000 px. Nothing sits on a card:
tables and figures sit on the page, separated by space and headings.

The one bold element is the layer diagram on System architecture. It is drawn
from generated data, with the core filled and every arrow pointing toward it or
down the stack, because that shape is the architecture's main claim. Everything
around it stays quiet. Diagrams use StrataKit's tokens, so one drawing serves
both themes. Bars use Dyno's validated chart palette, and every bar carries its
value.

## The 1.x to 2.0 comparison

`src/apiMap/` is written by hand, row by row, and each claim is checked against
the code. Its rows are fragments, one file per group to begin with: add yours as a
file of your own (`apiMap/CS-<n>.ts`, a list of rows) and `src/apiMap.ts` joins
them by group, so two branches never edit one file. `scripts/handbookData.mjs` reads 1.x's public names from its source, and
`test/handbookData.test.ts` fails when a 2.0 name in a row no longer exists, an
exported 2.0 name has no row, or a 1.x name or member doesn't exist. When the API
changes, add or fix the row; a row marked `inFlight` needs checking when that work
lands. `snippets/` holds its tasks: `<id>.next.ts` compiles against the real types
in that test (and with `tsc -p handbook`), and `<id>.1x.txt` has its `Cesium.` names
and static members checked against 1.x's source, while its instance members were read
from that source by hand, checked 2026-11-08. Use `yourIonToken` as the placeholder
in any snippet.

## The API reference

`src/tabs/reference.tsx` is the page for reading the whole public API: every
export of each `package.json` entry point, with its signatures, parameters, class
hierarchy, members, docs and source line. It is generated, not written:
`scripts/apiReference.mjs` reads the entry points with the TypeScript compiler (the
same files and rules as `api/surface.txt`) and writes
`handbook/generated/reference.json`, which `npm run handbook:data` runs (and Dyno's
server, on the first visit to Docs) and the tab loads when it opens. `node scripts/apiReference.mjs` alone writes just that file and
prints each group's count.

Groups are by entry point, then by area. `scripts/apiGroups.mjs` defines the groups;
its rules map a declaring file or directory to a group (the longest match wins), and
its overrides map a name. The rules and overrides are fragments, one file each in
`scripts/apiGroups/rules/`, so branches that each add one don't conflict (CS-1602). There is no "Other": a symbol no rule places is reported by the generator,
shown as "Unmapped", and fails `test/apiReference.test.ts` until a rule is added. The
test also checks that every line of `api/surface.txt` is in the reference, with the
same kind and tier, and that no rule places nothing.

Members marked `@internal`, and private and protected members, are left out. A
member a class inherits from another exported symbol is listed by name under that
symbol; its signature and docs are on the parent. A `{@link}` and the name of an
exported symbol in a type or in backticks are links. Pages are `reference/<id>` (an
id is `Name`, or `entry:Name` outside the core) and `reference/group/<group id>`, under
the base (`#/docs/` in Dyno).
The 1.x to 2.0 comparison stays its own tab.

## Code blocks

Use `CodeBlock` from `src/parts.tsx`, never a bare `pre`. It takes a language
(`ts`, `js`, `json`, `shell` or `text`) and draws real, copyable text on its own
surface with a border. Tokens come from `src/highlight.ts`, which runs the
stream parsers in `@codemirror/legacy-modes` with no editor, so it adds no
dependency. The token colors passed WCAG AA on each theme's block background,
checked on 2026-11-08 (4.5:1 is the floor; the lowest is 5.6:1); check again if
they change.

## Wording

Follow `AGENTS.md`: plain, short sentences; units and datums named. In frames and
camera prose never write "frame" alone: say reference frame, tick, render space
or render root. "Tick" stands in for "per frame" across the handbook. Code names
keep their names (`FrameGraph`).

Keep precision and accuracy apart. Precision is how finely a value can be
represented or repeated: a float32 step, the depth buffer's step. Accuracy is how
close it is to the truth or the best reference: within 27 km of DE440, a stated
±. Two computations agreeing is numerical agreement, and the text says which it
is. The catalog's `Precision` type and `"precise"` level keep their code names,
but they set accuracy, so prose calls them levels.

Stay neutral about other engines and 1.x. Say "other engines", "comparable
products" or name them, never "competitors". State what each publicly does, without
judging it or framing a race: no "ahead", "behind", "beat" or "win" in a comparison.

## Diagrams

A diagram earns its place by showing a mechanism better than prose. Everything in
one is real text, so it can be searched and printed, and nothing hides only behind
hover. `src/diagram.tsx` has what they share:

- `Board`: steps on swim lanes, with arrows drawn from where the cards really are. On
  a phone it becomes one column, each card naming its lane.
- `Tag`: a seam or decision named on a figure, which jumps to its entry.
- `useLayers`: layers of a dense figure that a reader can hide. All start on.

Details closed on screen print open.

| Diagram                                                                                                                                        | Source                                                                                                                                                                                                                                                          | Checked                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Rendering: the chart of the `FrameGraph`, its passes and textures                                                                              | Generated from `graph.addPass` and `graph.createTexture`                                                                                                                                                                                                        | Each build                   |
| Rendering: the chart's buffer columns, each pass's note, seams, decisions, the observer section                                                | By hand, in `src/pipeline.ts` and `src/tabs/rendering.tsx`. The build warns about any pass, test or code name that no longer matches                                                                                                                            | 2026-11-09                   |
| Rendering: how translucent terrain draws                                                                                                       | By hand, in `src/flows.tsx`                                                                                                                                                                                                                                     | 2026-11-08                   |
| Rendering: one tick, on three lanes                                                                                                            | By hand, in `src/tabs/rendering.tsx`                                                                                                                                                                                                                            | 2026-11-08                   |
| System architecture: the module stack; what an app loads                                                                                       | Layers, rules and sizes generated; each block's words by hand, in `src/modules.tsx`. A new layer shows as "Not yet described"                                                                                                                                   | Each build; words 2026-11-08 |
| System architecture: what loads when; bundle bars                                                                                              | Sizes generated; the board by hand, in `src/flows.tsx`                                                                                                                                                                                                          | 2026-11-08                   |
| System architecture: what runs on Jobs                                                                                                         | By hand, in `src/tabs/architecture.tsx`, from `packages/core/src/io/Jobs.ts`, `Engine.ts` and the design note docs/design/job-system.md                                                                                                                         | 2026-11-25                   |
| Shadows: one tick; a cascade seen from above                                                                                                   | By hand, in `src/tabs/shadows.tsx`                                                                                                                                                                                                                              | 2026-11-08                   |
| Shadows: how far the cascades reach                                                                                                            | Computed at build time by `packages/core/src/scene/shadows.ts` itself                                                                                                                                                                                           | Each build                   |
| Tessellation: the GPU pipeline, its bounds and measurements; the prior-art sources; the cull note's dice                                       | By hand, in `src/tabs/tessellation.tsx`, `src/sources.ts` and `src/pipeline.ts`, from the design note docs/design/breps-and-geometry-queries.md, and the plan 5 spec                                                                                            | 2026-11-11                   |
| B-reps: the form, kernels, workers; the b-rep adapter's routes, accuracy and timings; what B-reps and vectors share                            | By hand, in `src/tabs/breps.tsx`, from the design note docs/design/breps-and-geometry-queries.md, `packages/core/src/brep`, `examples/occt` and `packages/core/src/geometry`                                                                                    | 2026-12-04                   |
| One core, many uses: the vision as layers; the examples by mechanism                                                                           | By hand, in `src/tabs/unified.tsx`, from the overall plan, sections 13.26, 13.33 and 13.34                                                                                                                                                                      | 2026-11-10                   |
| 1.x to 2.0 API: the mapping and its tasks                                                                                                      | By hand, in `src/apiMap.ts` and `src/snippets.ts`. Counts and shares generated                                                                                                                                                                                  | 2026-11-08                   |
| Overview: the design targets and what they cost                                                                                                | By hand, in `src/goals.tsx`, `src/costs.tsx` and `src/tabs/overview.tsx`, from the plans and 1.x source. Figures generated where the data exists; others cite the plan                                                                                          | 2026-11-24                   |
| Overview: the capture of the viewer, `shots/live.webp`                                                                                         | Captured from Dyno's Docs viewer on a server of your own, cropped to the model, with no token, credits or account in it                                                                                                                                         | 2026-12-01                   |
| Dyno: how the pieces fit; each view by its job                                                                                                 | By hand, in `src/tabs/dyno.tsx`, from `bench/suite` and the design note docs/design/benchmark-suite.md                                                                                                                                                          | 2026-11-08                   |
| Dyno: screenshots in `shots/`                                                                                                                  | Captured by hand from a short run of the one redistributable scene, in both themes where cheap. Check each by eye for tokens and account details. Licensed renders never go in                                                                                  | 2026-11-08                   |
| Scene representation: what owns what                                                                                                           | By hand, in `src/tabs/scene.tsx`, from `SceneItem.ts`, `World.ts` and `Engine.ts`                                                                                                                                                                               | 2026-11-08                   |
| Tile selection: states; levels; mixed LOD; cache; debug views; transitions; LOD under curvilinear maps; culling; picking                       | By hand, in `src/flows.tsx` and `src/tabs/selection.tsx`; picking from the design note docs/design/pick-query-service.md                                                                                                                                        | 2026-11-29                   |
| Reference frame tree: the tree; one tick of answering                                                                                          | By hand, in `src/tabs/transformGraph.tsx` and `src/flows.tsx`                                                                                                                                                                                                   | 2026-11-08                   |
| Clipping: where a clip is tested; shapes and limits; the pipelines; b-rep section methods and tolerances; the mesh cap steps; what isn't built | By hand, in `src/tabs/clipping.tsx` and `snippets/clip.next.ts` (compiled), from the design note docs/design/geometry-through-placement-review.md, and `packages/core/src/scene/world/clips.ts`, `caps.ts`, `meshCaps.ts`, `packages/core/src/brep/section*.ts` | 2026-11-11                   |
| Curvilinear maps and routes: the route figure; measured fits and bounds; the varyings; `curvilinearAt` and the globe                           | By hand, in `src/tabs/transformGraph.tsx` and `snippets/curvilinearMap.next.ts` (compiled), from the design note docs/design/geometry-through-placement-review.md, and `packages/core/src/camera/route.ts` and `packages/core/src/transform/`                   | 2026-11-29                   |
| Cameras: one tick down the chain                                                                                                               | By hand, in `src/flows.tsx`                                                                                                                                                                                                                                     | 2026-11-08                   |
| Shading and linker: the routes to a pipeline                                                                                                   | By hand, in `src/flows.tsx`                                                                                                                                                                                                                                     | 2026-11-08                   |
| Precision and accuracy: the chain                                                                                                              | By hand, in `src/tabs/precision.tsx`                                                                                                                                                                                                                            | 2026-11-08                   |
| Vector rendering, Cesium ion: their flows                                                                                                      | By hand, in `src/flows.tsx`                                                                                                                                                                                                                                     | 2026-11-08                   |

When the frame graph gains a pass, the chart shows it under "Not yet described", and
the build warns. Add its note in `src/pipeline.ts`.

## Keeping it up to date

Dyno's server regenerates the figures on the first visit to Docs (`dyno serve start dyno`,
on your own port), and the tabs reload as you edit them. `npx @cesium/dyno docs export`
builds the file to hand out.

| What                                    | Where it comes from                                                                                                   | When it changes                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| API map                                 | `api/surface.txt`                                                                                                     | Each build                                                           |
| Layers, rules, imports, dynamic imports | `test/importBoundary.test.ts`, run over the import graph                                                              | Each build                                                           |
| Bundle sizes                            | `scripts/checkBundle.mjs`, the browser build (`scripts/build/browser.mjs`)                                            | Each build                                                           |
| Frame graph, layout sizes               | `graph.addPass` and `graph.createTexture` under `packages/core/src/`, `packages/core/src/render/generated/layouts.ts` | Each build                                                           |
| Run-time file sizes                     | The setup store on the building machine                                                                               | Each build                                                           |
| Project states                          | `work/projects` and `work/items`, counted by state in `scripts/handbookContent.mjs`                                   | Each build                                                           |
| Pinned runs                             | Dyno's results store (`pins.json` and the pinned runs' summaries), verdicts in words only                             | Each build                                                           |
| Each tab's status, checked date, drift  | `TAB_HEADERS` in `scripts/handbookContent.mjs`; drift from git                                                        | By hand for status and date; drift each build                        |
| Benchmarks                              | `bench/results`, `handbook/baselines`                                                                                 | Each build                                                           |
| Outside facts                           | `src/sources.ts`, cited from each tab                                                                                 | By hand; a source is marked for rechecking 90 days after it was read |
| Prose and hand-drawn diagrams           | `src/tabs/*.tsx`, each with a "checked" date                                                                          | By hand, with the change they describe                               |

`test/handbookData.test.ts` fails when a source changes shape, naming what to
update in `scripts/handbookData.mjs`.

By hand, when the work changes it:

- A plan lands: fill in or correct its deep dive. Its project's state on the
  Overview, System architecture, Shading and Browser compatibility is counted
  from `work/`, so it moves by itself; the sentences around it are by hand. A
  tab goes from stub to sketch to accurate through its `status` in `TAB_HEADERS`
  (`scripts/handbookContent.mjs`), with the `checked` date of the day you read
  it against the code and the tracker. Change `checked` when you re-read a tab,
  not when you move a path in it: a tab whose files changed after its `checked`
  date shows a warning at its head.
- Performance figures cite a run by ID and date: a run in `bench/results` (its
  file's name), or a run pinned in Dyno's results store (`dyno pin <id>`),
  never a number copied from a note. Write the verdict in words. The measured
  values and the machine stay in the store.
- A new entry point or layer: add its words to `MODULES` in
  `src/modules.tsx`. The diagram places known layers by hand and the
  table lists every layer, so a new one shows in the table first.
- A new dynamic import: add what triggers it to `TRIGGERS` in `src/tabs/architecture.tsx`. Until then the
  table says "Not yet described".
- A browser ships or a proposal moves: read the page, update the tab, and set
  `checked` in `src/sources.ts`.
- An RTX baseline: see `baselines/README.md`.

## Decided while sketching (cheap to change)

- The side list rather than top tabs, as above.
- `handbook/` as the location.
- One built file rather than a zip or a folder of assets, as it stays small.
- Generated data isn't committed, so a checkout builds its own figures. A shared
  copy of the page shows the commit it was built from.
- The API tab lists every export as `api/surface.txt` has it.
