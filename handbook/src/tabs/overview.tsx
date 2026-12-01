import type { ReactNode } from "react";
import {
  count,
  data,
  day,
  size,
  libraryEntry,
  referenceAdapter,
} from "../data.ts";
import { drawScaling, ms, num } from "./benchmarks.tsx";
import { Costs } from "../costs.tsx";
import { GoalList } from "../goals.tsx";
import { getLiveViewer } from "../hostSlots.ts";
import {
  C,
  CodeBlock,
  DataTable,
  Generated,
  Page,
  ProjectList,
  ProjectState,
  Section,
  Written,
} from "../parts.tsx";
import { docsHref, dynoHref, inDyno } from "../nav.ts";

// The viewer's stage is dark in both themes, so one capture serves both.
const LIVE_SHOT = (
  import.meta.glob("../../shots/live.webp", {
    query: "?inline",
    import: "default",
    eager: true,
  }) as Record<string, string>
)["../../shots/live.webp"];

/**
 * Seeing the engine run. In Dyno's Docs page the host supplies a live viewer.
 * In the export there is no engine, so it shows a capture of that viewer and
 * how to run Dyno, which has it.
 */
function SeeItRun() {
  const Live = inDyno() ? getLiveViewer() : undefined;
  if (Live) {
    return <Live />;
  }
  return (
    <>
      <p>
        The engine runs live in Dyno, the workbench that comes with the
        repository, which has a viewer for any content in either engine. This
        page is a copy of the handbook with no engine in it; here is the viewer
        as it looked when this page was made.
      </p>
      {LIVE_SHOT ? (
        <div className="dyno-shot">
          <img
            src={LIVE_SHOT}
            alt="Dyno's viewer showing a 3D model of a delivery truck on a grey ground."
            decoding="async"
          />
        </div>
      ) : null}
      <p>
        To run it, you need a clone of the repository, Node 24 or later and a
        browser with WebGPU. From the clone:
      </p>
      <CodeBlock
        language="shell"
        code={`pnpm install
npm run setup
npm run dev`}
      />
      <p>
        The last command starts Dyno and prints its address. Open it, then
        choose <strong>Viewer</strong> in the side rail to load a model or a
        tileset, or <strong>Examples</strong> for what each feature is for. The{" "}
        <a href={docsHref("dyno")}>Dyno</a> tab says more.
      </p>
    </>
  );
}

/**
 * What each row says by hand has a date under the table. A row's "state" that
 * is a project's is counted from work/ (scripts/handbookContent.mjs), so it
 * can't fall behind the tracker.
 */
const MILESTONES: { work: string; what: string; state: ReactNode }[] = [
  {
    work: "M0 to M4",
    what: "Foundations and spikes, GPU-driven glTF, unified streaming and 3D Tiles, the globe, visual parity",
    state: "Built",
  },
  {
    work: "Benchmark suite",
    what: "Dyno: a catalog of real scenes, run in 1.x and 2.0, with verdicts, trends and image checks",
    state: "Built, growing",
  },
  {
    work: "Custom shading, real-time tracks",
    what: "Slang as the one shader source, a linker, styled point layers up to 10 million points",
    state: "Built",
  },
  {
    work: "Frames plans 1 to 4b",
    what: "Time and ephemerides, the reference frame tree, measurement, engineering coordinates over PROJ, tileset placement",
    state: "Built",
  },
  {
    work: "Plan 5a",
    what: "Render space, anchors, the camera chain, the entry points and their dependency rule",
    state: "Built; its review items go to the API review",
  },
  {
    work: "Plan 5b",
    what: "The frames library: two-vector reference frames, rig presets, piecewise reference frames, accuracy composed beyond first order, rays through the reference frames, bulk work, and a time formatter",
    state: (
      <>
        Built, except what CS-239 and CS-240 carry forward. Each task is checked
        against the code under the table.
        <ProjectList ids={["CS-189"]} />
      </>
    ),
  },
  {
    work: "The transform graph",
    what: "One tree of reference frames whose edges are affine or curvilinear: vertical exaggeration, projections, bends and lenses as nodes that content sits under. A route compiles to one GPU function with df64 center constants; picks, measurements, accuracy and clips go through it; views take their own parameters or routes",
    state: "Built (tasks 1 to 8), with a gallery example; follow-ups open",
  },
  {
    work: "Level of detail and culling under curvilinear maps",
    what: "An error exponent, exact drawn height ranges, geomorphing and imagery cross-fades, mixed LOD with exact holes, horizon culling from the drawn terrain, two-phase GPU occlusion culling of draws, and coarsening of long-hidden tiles. Debug views, and an inspector with a recorder, for seeing what they do",
    state:
      "Built; the exponent's default is 0.3, from a re-sweep. At exponent 1 under a steep map, terrain converges but needs more imagery slices than a device has; what gives there is open",
  },
  {
    work: "Core IR (the design note docs/design/core-ir.md)",
    what: "One small typed IR on KHR_interactivity's vocabulary for styles, transforms and materials, with a CPU evaluator, differentiation and bounds, and emitters for WGSL and GLSL ES. WGSL becomes a front end, not the contract",
    state: (
      <>
        <ProjectState id="CS-10" />. The core, the JSON format, the passes and
        both emitters are in the engine, and the transform graph's functions
        compile through it. Styles and the front ends are not on it yet
      </>
    ),
  },
  {
    work: "Threads, jobs, renderers and engine profiles (the design note docs/design/investigations-2026-11-13.md)",
    what: "The engine on either thread behind one API, a job scheduler, loading as refinement, a renderer behind each view with support reports, and a profile system where the app owns the look and the engine owns fidelity",
    state: <ProjectList ids={["CS-8", "CS-9", "CS-12", "CS-13", "CS-15"]} />,
  },
  {
    work: "Transitions, streaming robustness, live MaterialX editing",
    what: "Nothing pops when a level of detail changes, deadlines and retries for every fetch with 1.x's request options, and an editable MaterialX gallery example",
    state: <ProjectList ids={["CS-14", "CS-16", "CS-11"]} />,
  },
  {
    work: "B-reps, GPU tessellation and CSG",
    what: "Exact b-rep geometry behind a query interface, every face diced and trimmed per pixel on the GPU at degrees 1 to 7, kernels in workers, and a CSG workspace on SMLib or Open CASCADE",
    state: "Built, provisional API",
  },
  {
    work: "Clipping and sections",
    what: "World clips of planes, boxes and polygon prisms in any frame, GPU section caps, exact b-rep caps, clip effects (discard, ghost, shade), curvilinear clips across a curvilinear map",
    state: "Built",
  },
  {
    work: "Plans 5c onwards and the public API review (CS-102), rebased",
    what: "A second body, controllers and animation (5c and 5d rewritten against the transform graph), the physical sky per body, design space, the Artemis II replay, and the API review, which also removes placement modes and renames the declared extensions to 3D Tiles 2.0's",
    state: <ProjectList ids={["CS-188"]} />,
  },
  {
    work: "A shared IR and styling",
    what: "One IR under transform functions, 3D Tiles styling and vector styling; restricted JavaScript as a front end (plan 13.38, a brainstorm)",
    state: "Open: nothing decided",
  },
  {
    work: "M5, M6",
    what: "Performance hardening; compute showcases such as splats and point clouds",
    state: "Open",
  },
];

/** Plan 5b's tasks, each read against the code (2026-11-23). */
const PLAN_5B: { task: string; state: ReactNode; where: ReactNode }[] = [
  {
    task: "1. The accuracy baseline and explicit timeouts",
    state: "Built",
    where: (
      <>
        <C>test/data/accuracyBaseline.test.ts</C> and{" "}
        <C>test/fixtures/frames/accuracyBaseline.json</C>
      </>
    ),
  },
  {
    task: "2. Two-vector reference frames, freezing, angular velocity",
    state: (
      <>
        Built. Two angular-velocity cases miss the plan's tolerance and stay as
        known misses in the data test; CS-240 carries them
      </>
    ),
    where: (
      <>
        <C>packages/frames/src/twoVector.ts</C>,{" "}
        <C>packages/frames/src/motion.ts</C>, <C>test/twoVector.test.ts</C>
      </>
    ),
  },
  {
    task: "3. Rig presets, and a held rig that says why",
    state: "Built",
    where: (
      <>
        <C>packages/frames/src/presets.ts</C> (<C>rigPreset</C>) and{" "}
        <C>CameraLayer.held</C> in{" "}
        <C>packages/core/src/camera/CameraLayer.ts</C>
      </>
    ),
  },
  {
    task: "4. The accuracy composer beyond first order",
    state: "Built",
    where: (
      <>
        <C>packages/frames/src/covariance.ts</C>,{" "}
        <C>packages/frames/src/frameAccuracy.ts</C>,{" "}
        <C>packages/frames/src/pointAccuracy.ts</C>,{" "}
        <C>test/accuracyComposer.test.ts</C>
      </>
    ),
  },
  {
    task: "5. Every term stated; accuracyOf and the explorer's walk on the composer",
    state: (
      <>
        Half built. The edges state every term. <C>accuracyOf</C> and the
        explorer's walk are not rebuilt on <C>separationAccuracy</C>, which
        needs a pass of its own (CS-239)
      </>
    ),
    where: <C>packages/measure/src/accuracy.ts</C>,
  },
  {
    task: "6. Piecewise reference frames",
    state: "Built",
    where: (
      <>
        <C>packages/frames/src/piecewise.ts</C>, <C>test/piecewise.test.ts</C>
      </>
    ),
  },
  {
    task: "7. Rays through the reference frame tree, body and impostor targets",
    state: (
      <>
        Built. A standing query taking its revision from the resolver's routes
        remains (CS-240)
      </>
    ),
    where: (
      <>
        <C>packages/core/src/query/frameRays.ts</C>,{" "}
        <C>packages/core/src/query/ellipsoidBackend.ts</C>,{" "}
        <C>test/frameRays.test.ts</C>
      </>
    ),
  },
  {
    task: "8. Rays against a tileset's retained geometry",
    state: (
      <>
        Built. Culling by the tiles&apos; bounding volumes, and the terrain band
        near the poles, remain (CS-240)
      </>
    ),
    where: (
      <>
        <C>packages/core/src/query/geometryBackend.ts</C>,{" "}
        <C>test/geometryRays.test.ts</C>
      </>
    ),
  },
  {
    task: "9. Bulk work, sliced under the tick budget",
    state: "Built",
    where: (
      <>
        <C>packages/core/src/core/bulk.ts</C>,{" "}
        <C>packages/frames/src/bulk.ts</C>, <C>test/bulk.test.ts</C>,{" "}
        <C>test/framesBulk.test.ts</C>
      </>
    ),
  },
  {
    task: "10. measureSpan as bulk work, one light-time solve, PROJ batches",
    state: "Built",
    where: (
      <>
        <C>packages/measure/src/measure.ts</C> (<C>measureSpan</C>), the
        light-time solve in <C>packages/measure/src/accuracy.ts</C>, and{" "}
        <C>toBodyFixedBatch</C> in{" "}
        <C>packages/crs/src/engineering/EngineeringFrame.ts</C>
      </>
    ),
  },
  {
    task: "11. A time formatter in the time library",
    state: "Built",
    where: (
      <>
        <C>packages/time/src/format.ts</C>, <C>test/timeFormat.test.ts</C>
      </>
    ),
  },
  {
    task: "12. The time controls on the formatter",
    state: "Built",
    where: (
      <>
        <C>zoneOf</C> in <C>packages/ui/src/timeControls.ts</C>,{" "}
        <C>test/timeControlsFormat.test.ts</C>
      </>
    ),
  },
  {
    task: "13. Docs, the plan note, the final gates",
    state: (
      <>The plan note is written. The gates were not re-run for this check</>
    ),
    where: (
      <>
        <C>docs/design/bodies-frames-and-engineering-coordinates.md</C>, "Frames
        5b results"
      </>
    ),
  },
];

const CLONE =
  "git clone --branch cesium-2.0-webgpu-poc https://github.com/CesiumGS/cesium.git";

const QUICK_START = `cd cesium
pnpm install
npm run setup
npm run dev`;

/** The newest run of a suite on the reference machine, cited by ID and date. */
function NumbersSoFar() {
  const reference = referenceAdapter();
  const baseline = reference?.suites.baseline;
  const groups = reference ? drawScaling(reference) : [];
  const most = groups[groups.length - 1];
  const oldCpu = num(most?.old, "cpu/frame ms");
  const nextCpu = num(most?.next, "cpu/frame ms");
  return (
    <ul>
      {reference &&
      baseline &&
      most &&
      oldCpu !== undefined &&
      nextCpu !== undefined ? (
        <li>
          At {count(most.draws)} draws, main-thread CPU per tick was{" "}
          {ms(oldCpu)} in 1.x and {ms(nextCpu)} in 2.0 (these timings have 0.1
          ms resolution). Baseline suite, run <C>{baseline.lastRun}</C>,{" "}
          {day(baseline.lastDate)}, on {reference.adapter}. The run predates
          plan 5a and the transform graph.
        </li>
      ) : null}
      {data.pinnedRuns.length > 0 ? (
        data.pinnedRuns.map((r) => (
          <li key={r.id}>
            Pinned run <C>{r.id}</C>
            {r.date ? `, ${day(r.date)}` : ""}: {r.verdict}.
          </li>
        ))
      ) : (
        <li>
          No run is pinned in Dyno&apos;s results store yet, so no figure here
          comes from it. The <a href={docsHref("benchmarks")}>Benchmarks</a> tab
          lists pinned runs by ID and date when there are any.
        </li>
      )}
      <li>
        The history notes under <C>docs/history/</C> record larger gains against
        1.x across the scene catalog, and for moving points. Those runs were not
        kept with IDs and predate plan 5a and the transform graph, so this page
        doesn&apos;t repeat their figures. New baselines will replace them.
      </li>
    </ul>
  );
}

export function Overview() {
  const core = libraryEntry("core");
  return (
    <Page
      tab="overview"
      title="A WebGPU engine for CesiumJS 2.0"
      lede={
        <>
          Cesium 2.0 is a clean-slate engine, WebGPU first: a WebGL 2 renderer
          is planned, with its seam built. It is built as an embeddable
          rendering core, in seven packages: small at its center, with time,
          reference frames, coordinates, measurement and widgets as optional
          packages, and seams where a host application can supply its own
          services. Where content sits in a tree of transforms decides how it is
          placed, reprojected or deformed, and the core compiles that tree for
          the GPU. It is a proof of concept today (version {data.meta.version}),
          and its public API is still open to change.
        </>
      }
    >
      <Section title="Quick start: run Dyno">
        <p>
          Dyno is the app for measuring and exploring the engine. You need Node
          24 or later, pnpm 11.12 or later, and a browser with WebGPU. Node 24
          ships corepack, which provides the pnpm version the repository names
          once you run <C>corepack enable pnpm</C>. Node 25 and later don't ship
          it: run <C>npm install --global corepack</C> first, or install pnpm
          with <C>npm install --global pnpm@11.12.0</C>. The engine is on the{" "}
          <C>cesium-2.0-webgpu-poc</C> branch of the{" "}
          <a href="https://github.com/CesiumGS/cesium/tree/cesium-2.0-webgpu-poc">
            CesiumGS/cesium
          </a>{" "}
          repository:
        </p>
        <CodeBlock language="shell" code={CLONE} />
        <p>Then:</p>
        <CodeBlock language="shell" code={QUICK_START} />
        <p>
          You only need <C>setup</C> once per machine. It fetches the tools and
          checks the pinned CesiumJS 1.x that <C>pnpm install</C> put in place.
          The branch no longer holds 1.x&apos;s source (CS-611): the pinned
          CesiumJS 1.x is a dev dependency, <C>cesium-1x</C>, which Dyno and the
          parity suites load.{" "}
          {inDyno() ? (
            <>
              You are in Dyno now: its other pages are in the rail, and{" "}
              <a href={dynoHref("overview")}>Overview</a> there compares 2.0
              with 1.x on each machine.
            </>
          ) : (
            <>
              When the server is up, open{" "}
              <a href="http://127.0.0.1:5190">http://127.0.0.1:5190</a>.
            </>
          )}
        </p>
        <p>
          To load your own Cesium ion content, paste your token into{" "}
          <strong>ion token</strong> at the foot of Dyno's side rail. Without
          one, the evaluation token reaches public assets only. More on the{" "}
          <a href={docsHref("dyno")}>Dyno</a> tab.
        </p>
      </Section>

      <Section title="See it run">
        <SeeItRun />
      </Section>

      <Section title="What it's aiming for">
        <p>
          Fourteen targets. Each has a state today, and opens to show where 1.x
          stands, what 2.0 has, and the tab that goes deeper. 1.x is the visual
          and behavioral reference the tests compare against, not an
          architectural template, and the differences below come from when and
          for what each was designed.
        </p>
        <GoalList />
        <Written
          from="the overall plan, sections 1, 2, 8, 10 and 14, the plan 5 spec, 1.x's source, and generated data"
          on="2026-11-08"
        />
      </Section>

      <Section title="What it costs">
        <Costs />
        <div className="open-question">
          <h3>An open question: the real cost of reaching production</h3>
          <p>
            How do evolving AI-driven development workflows change the real time
            and money costs here? Nobody has that answer yet, and this is an
            invitation to discuss it, not a conclusion.
          </p>
          <p>
            The prototype was developed with heavy use of coding agents, under
            human direction. From git, 2.0 has {count(data.history.commits)}{" "}
            commits between {day(data.history.firstDate)} and{" "}
            {day(data.history.lastDate)}, of which{" "}
            {count(data.history.withAgent)} name a coding agent as co-author,
            and {count(data.counts.testFiles)} test files. That pace may not
            predict the cost of production.
          </p>
          <p>Whatever the tooling, going to production involves:</p>
          <ul>
            <li>the public API review (CS-102) and documentation</li>
            <li>1.x parity gaps, migration, and a migration guide</li>
            <li>the plan's open performance and compute milestones (M5, M6)</li>
            <li>browser reach, and testing on real hardware</li>
            <li>a security review, and licensing, including of data</li>
            <li>human review capacity</li>
            <li>long-term maintenance, and who owns it</li>
            <li>how community contribution works</li>
          </ul>
          <p>Questions to discuss:</p>
          <ul>
            <li>
              Which of these does the tooling change, and which does it leave as
              they are?
            </li>
            <li>
              How much human review does production code need, and how would we
              know it's enough?
            </li>
            <li>What does maintaining this code take, years from now?</li>
            <li>
              How does the community contribute to, and trust, code written this
              way?
            </li>
            <li>
              What should be measured from here, so that any later estimate
              rests on evidence?
            </li>
          </ul>
        </div>
        <Written
          from="the overall plan, sections 3 and 13.17 and its milestones, the plan 5 spec, the code and git"
          on="2026-11-08"
        />
      </Section>

      <Section title="Where it stands">
        <p>
          The umbrella package re-exports {count(data.surface.total)} public
          names across {data.surface.entries.length} entry points, from seven
          packages (<C>core</C>, <C>time</C>, <C>frames</C>, <C>crs</C>,{" "}
          <C>measure</C>, <C>ui</C> and the umbrella itself). The repository has{" "}
          {count(data.counts.testFiles)} test files and{" "}
          {count(data.counts.slangFiles)} Slang shader modules. Its core loads
          at {size(core?.loadKb)} ({size(core?.loadGzipKb)} gzipped). A
          globe-only Viewer loads {size(data.bundles.globeOnly.main.kb)} (
          {size(data.bundles.globeOnly.main.gzipKb)} gzipped), with none of the
          data behind the reference frames' higher-accuracy level in it.
        </p>
        <Generated
          from={
            <>
              <C>api/surface.txt</C>, the import graph and the browser build
            </>
          }
        />
        <DataTable
          label="Work so far and planned"
          columns={[
            { head: "Work", cell: (r) => r.work },
            { head: "What it covers", cell: (r) => r.what },
            { head: "State", cell: (r) => r.state },
          ]}
          rows={MILESTONES}
        />
        <p className="provenance">
          Where a state is a project's, it is counted from the work items in{" "}
          <C>work/</C> when this page is built, so it can't fall behind the
          tracker.
        </p>
        <Written
          from="the overall plan (sections 13.26, 13.33, 13.37, 13.38, 13.41 and 13.42), the transform graph plan, the engine profiles plan, the work items and git"
          on="2026-11-23"
        />
        <h3>Plan 5b, task by task</h3>
        <p>
          The frames library has 13 tasks. Each is checked here against the code
          and its tests, as of the date below. The plan's own results note is
          the section "Frames 5b results" of{" "}
          <C>docs/design/bodies-frames-and-engineering-coordinates.md</C>.
        </p>
        <DataTable
          label="Plan 5b's tasks against the code"
          columns={[
            { head: "Task", cell: (r) => r.task },
            { head: "State", cell: (r) => r.state },
            { head: "In the code", cell: (r) => r.where },
          ]}
          rows={PLAN_5B}
        />
        <Written
          from="docs/superpowers/plans/2026-11-07-frames-5b-frames-library.md, read against the files named in each row"
          on="2026-11-23"
        />
      </Section>

      <Section title="What the numbers say so far">
        <NumbersSoFar />
      </Section>

      <Section title="How to read this handbook">
        <p>
          <strong>If you decide what gets built:</strong> this tab, Browser
          compatibility, Benchmarks and Spec extensions.{" "}
          <strong>If you work on 1.x:</strong> Differences from 1.x, then Public
          API, then the deep dive nearest your area.{" "}
          <strong>If you might embed the engine:</strong> System architecture,
          which lists the seams a host can fill.{" "}
          <strong>
            If you care about deformation, reprojection or exaggeration:
          </strong>{" "}
          Inside the core, then the Transform graph tab.
        </p>
        <p>
          Each tab says how far it goes: accurate today, a sketch, or a stub.
          Each figure says whether it was generated from the repository or
          written by hand, and when. The overall plan,{" "}
          <C>CESIUM2_WEBGPU_PLAN.md</C>, holds the full reasoning behind all of
          it.
        </p>
      </Section>
    </Page>
  );
}
