import { data, size } from "../data.ts";
import { LoadingStages } from "../flows.tsx";
import { LoadStories, ModuleRules, ModuleStack } from "../modules.tsx";
import {
  C,
  Cite,
  DataTable,
  Figure,
  Generated,
  Page,
  ProjectState,
  Section,
  Written,
} from "../parts.tsx";
import { docsHref } from "../nav.ts";

const PATHS: Record<string, string> = {
  core: "cesium",
  time: "cesium/time",
  frames: "cesium/frames",
  crs: "cesium/crs",
  measure: "cesium/measure",
  ui: "cesium/ui",
};

/** Dynamic imports, and what makes each one load. */
const TRIGGERS: Record<string, string> = {
  "packages/frames/src/providers/earthOrientation.ts":
    'A reference frame asks for the "precise" level of Earth orientation (the IAU 2006/2000A series)',
  "packages/frames/src/providers/ephemeris.ts":
    "A reference frame needs the ephemeris (DE440 packs)",
  "packages/core/src/scene/slang.ts":
    "A custom shader compiles Slang at run time (CustomShader.fromSlang)",
  "packages/core/src/webgl2/index.ts":
    'The engine\'s device choice needs the WebGL 2 tier: the renderer option is "webgl2", or "auto" and WebGPU is missing. WebGPU users never load it',
  "packages/core/src/transform/irPasses.ts":
    "A route needs the route compiler's IR (a curvilinear map or a function map). A default view starts without it",
  "packages/frames/src/ephemeris/frameRoles.ts":
    "A frame catalog loads its data by role: the manifest, each file's checksum, and the leap-second and staleness rules",
  "packages/ui/src/recorder.ts":
    "The Viewer's recorder starts (the inspector's recording of per-tick numbers)",
  "packages/ui/src/sseProbe.ts":
    "A development-only URL setting, probe=sse, asks the Viewer to compare terrain selection distances",
};

const SEAMS = [
  {
    seam: "Requests and credentials",
    fills:
      "How every request is made: a host's transport, proxies and headers per origin, a hook that signs or moves a request, and credentials that renew after a 401",
    default:
      "FetchProvider.default: the one place the engine fetches from, with a test that fails on any other fetch",
  },
  {
    seam: "Frame resolver",
    fills: "Where is reference frame A in B at this scene time",
    default: "The core's transform table, or the frames module",
  },
  {
    seam: "Coordinate service",
    fills: "A content CRS to geodetic, grid factors, the recorded operation",
    default: "PROJ, through projCoordinateService",
  },
  {
    seam: "Curvilinear transforms",
    fills:
      "A deformation or a projection the engine doesn't ship, as a node of the transform graph",
    default:
      "Built-ins in Slang with a TypeScript mirror, or your own function as restricted JavaScript, which the engine parses and never evaluates",
  },
  {
    seam: "Snap service",
    fills: "Exact snaps, answered after a provisional client one",
    default: "ClientSnapService over retained tile geometry",
  },
  {
    seam: "Spatial queries",
    fills: "Rays, line of sight, heights, picks: asynchronous and batched",
    default: "CPU structures and compute traversal",
  },
  {
    seam: "Selection policy",
    fills: "Which tiles to draw and load",
    default: "Budgeted, with Stepwise for parity with 1.x",
  },
  {
    seam: "Controllers",
    fills: "Input, constraints, what a gesture means",
    default: "Globe and inspect controllers, replaceable",
  },
  {
    seam: "Content sources",
    fills:
      "What a format or service is, as a kind registered by module URL: what it loads, its decoders on the worker pool, what it writes",
    default:
      "The seam and its host are built, and glTF files load through it; 3D Tiles and the globe still load as before and move behind it next",
  },
  {
    seam: "Render features",
    fills:
      "A module's own passes in named slots, and what it does for picks, rays and shadows",
    default:
      "Experimental: the opaque, translucent and post slots; ground and overlay reserved",
  },
  {
    seam: "Asset resolvers",
    fills:
      "Where an asset lives: a reference in; its URL, credentials, credits, version and kind out",
    default:
      "The URL resolver; ion's from its module (ionResolver); a host's own, written with defineResolver",
  },
  {
    seam: "Fetch and credential provider",
    fills:
      "How every request the engine makes is sent: renewable credentials retried once after a 401, proxies, per-origin headers and credentials mode, request and response hooks",
    default:
      "FetchProvider over the browser's fetch, with Credential, DefaultProxy and ForwardingProxy",
  },
  {
    seam: "Imagery and terrain providers",
    fills:
      "Where a globe's imagery and terrain tiles come from: a tiling scheme (the two quadtrees or an OGC tile matrix set), each tile's URL or the provider's own fetch, renewable credentials, required and per-tile credits",
    default:
      "URL templates, ion's own imagery, Bing through ion, and quantized mesh",
  },
];

/** The package map's three kinds (docs/design/package-map.md), proposed. */
const PACKAGE_KINDS = [
  {
    kind: "Capability",
    packages:
      "@cesium/core, @cesium/time, @cesium/frames, @cesium/crs, @cesium/measure, @cesium/ui",
    does: "Defines the stable API and owns the interfaces it consumes. The order is today's: core, then time, frames, coordinates and measurement, with the widgets on top",
  },
  {
    kind: "Adapter",
    packages:
      "source-* (content sources), loader-* (formats and decoders), imagery-* (imagery and terrain), data-* (outside data), geocoder-*, crs-proj (PROJ), tiling-native; service bundles such as @cesium/ion",
    does: "Implements one of those interfaces, so an app can leave it out or supply its own",
  },
  {
    kind: "Umbrella",
    packages: "cesium",
    does: "Depends on the standard set, re-exports it, and is the one place that chooses defaults",
  },
];

const GRAPH_MODULES = [
  {
    module: "transform",
    holds:
      "The graph (affine, curvilinear and switch nodes), routes, the IR with its parser, autodiff, intervals and WGSL, the compiler, accuracy along a route, and point and measurement queries in any node",
    rule: "No geo knowledge, and it imports none of the modules below",
  },
  {
    module: "transforms",
    holds:
      "Generic built-in curvilinear transforms: bend, twist, taper, lattice, scale-about, bump, radial distortion, corridor unroll, velocity model",
    rule: "Imports only the transform core, math and closed forms",
  },
  {
    module: "georeference",
    holds:
      "The geo transforms on an ellipsoid (vertical exaggeration, height offset, flatten), reprojection nodes (UTM, transverse Mercator, Lambert, web Mercator, geocentric), and Georeference, which places a design model on a body",
    rule: "Same rule as transforms",
  },
  {
    module: "frames",
    holds:
      "The catalog of reference frames, Earth orientation and ephemerides: data feeding the graph, with curvilinearFrame and switchFrame putting nodes in it",
    rule: "Its own entry point, cesium/frames",
  },
];

export function Architecture() {
  const { globeOnly, library } = data.bundles;
  const lazyChunks = [
    ...globeOnly.lazy.map((c) => c.name),
    ...library.entries.flatMap((e) => e.lazy.map((c) => c.name)),
  ];
  return (
    <Page
      tab="architecture"
      title="System architecture"
      lede={
        <>
          Seven packages under one umbrella, where only the core is required.
          Time, reference frames, coordinates, measurement and the widgets are
          optional packages on top of it, so an app pays only for what it
          imports, and a host application can replace any of them. The transform
          graph, which places, reprojects and deforms content, is part of the
          core.
        </>
      }
    >
      <Section title="The modules, and what each one costs">
        <p>
          Read the stack from the top: each block can use what's under it. Only
          the core is always there. Everything marked optional stays out of your
          app unless you import it.
        </p>
        <Figure caption="Sizes are uncompressed unless they say gzipped. They count shared code, so they don't add up.">
          <ModuleStack />
        </Figure>
        <Generated
          from={
            <>
              the packages&apos; package.json files and their imports, a library
              build, the bundle check and the setup store
            </>
          }
        />
        <ModuleRules />
        <p>
          One detail the stack leaves out. A package reaches names another
          doesn&apos;t publish only through that package&apos;s internal entry (
          {data.layers.internalEntries.map((f, i) => (
            <span key={f}>
              {i > 0 ? ", " : ""}
              <C>{f}</C>
            </span>
          ))}
          ), and only the names the boundary test lists. It fails on any import
          that breaks these rules.
        </p>
      </Section>

      <Section title="From entry points to packages">
        <p>
          The entry points above re-export seven packages, which 2.0's code
          moved into (CS-835): <C>core</C>, <C>time</C>, <C>frames</C>,{" "}
          <C>crs</C>, <C>measure</C>, <C>ui</C> and the umbrella, <C>cesium</C>{" "}
          (the folder <C>packages/cesium</C>). They are released together at one
          version, with Changesets (CS-888), and built with pnpm (CS-1091). A
          host can install a packed pre-release build at a named commit
          (CS-938). Their names are under review with the public API review (the
          design note docs/design/package-map.md). There are three kinds of
          package, and one rule between them: a capability package never depends
          on an adapter.
        </p>
        <DataTable
          label="Kinds of package"
          columns={[
            { head: "Kind", cell: (r) => r.kind },
            { head: "Packages", cell: (r) => r.packages },
            { head: "What it does", cell: (r) => r.does },
          ]}
          rows={PACKAGE_KINDS}
        />
        <p>
          Each adapter is named for the interface it implements, so a host
          application can see what it would replace. A module that isn't ready
          when the API freezes ships on a 0.x version line, outside the
          umbrella, until it passes review.
        </p>
        <Written
          from="the design note docs/design/package-map.md"
          on="2026-11-21"
        />
      </Section>

      <Section title="What your app loads">
        <p>
          What you pay for depends on what you import, and most of the weight
          only arrives if it's used.
        </p>
        <Figure caption="Generated from a library build, the bundle check and the setup store on the machine that built this page. A Viewer also brings its widgets.">
          <LoadStories />
        </Figure>
      </Section>

      <Section title="What loads when">
        <Figure caption="Each stage loads only when something asks for it. Sizes are generated, from a library build and the setup store on the machine that built this page.">
          <LoadingStages />
        </Figure>
        <p>
          <C>scripts/checkBundle.mjs</C> guards the first stage: it fails if a
          globe-only Viewer's page-load chunks hold the X, Y or s series or the
          DAF reader. Its current verdict:{" "}
          {globeOnly.clean ? "clean" : "failing"}.
        </p>
        <DataTable
          label="Dynamic imports"
          columns={[
            {
              head: "Loaded on demand",
              cell: (r) => <C>{r.to}</C>,
            },
            { head: "From", cell: (r) => <C>{r.from}</C> },
            {
              head: "What makes it load",
              cell: (r) => TRIGGERS[r.to] ?? "Not yet described",
            },
          ]}
          rows={data.layers.dynamicImports}
        />
      </Section>

      <Section title="Bundle sizes">
        <DataTable
          label="Bundle sizes per entry point"
          columns={[
            { head: "Entry point", cell: (r) => <C>{PATHS[r.entry]}</C> },
            {
              head: "Its own module",
              numeric: true,
              cell: (r) => size(r.ownKb),
            },
            {
              head: "With what it imports",
              numeric: true,
              cell: (r) => size(r.loadKb),
            },
            {
              head: "Gzipped",
              numeric: true,
              cell: (r) => size(r.loadGzipKb),
            },
            {
              head: "On demand",
              numeric: true,
              cell: (r) => (r.lazyKb > 0 ? size(r.lazyKb) : "none"),
            },
          ]}
          rows={["core", "time", "frames", "crs", "measure", "ui"].flatMap(
            (id) => library.entries.filter((e) => e.entry === id),
          )}
        />
        <Generated
          from={
            <>
              the browser build, <C>scripts/build/browser.mjs</C>
            </>
          }
        />
        <p>
          Entry points share chunks, so these sizes don't add up: an app that
          imports two pays for their shared code once. Worker and WebAssembly
          files are separate from these sizes.
        </p>
        <h3>Globe-only Viewer</h3>
        <DataTable
          label="Chunks of a globe-only Viewer"
          columns={[
            { head: "Chunk", cell: (r) => r.name },
            { head: "Loads", cell: (r) => r.when },
            { head: "Size", numeric: true, cell: (r) => size(r.kb) },
          ]}
          rows={[
            { name: "main", when: "with the page", kb: globeOnly.main.kb },
            ...globeOnly.eager.map((c) => ({
              name: c.name,
              when: "with the page",
              kb: c.kb,
            })),
            ...globeOnly.lazy.map((c) => ({
              name: c.name,
              when: "on demand",
              kb: c.kb,
            })),
          ]}
        />
        <Generated from={<C>scripts/checkBundle.mjs</C>} />
        <h3>Fetched at run time</h3>
        <DataTable
          label="Files fetched at run time"
          columns={[
            { head: "What", cell: (r) => r.what },
            { head: "File", cell: (r) => <C>{r.name}</C> },
            { head: "Size", numeric: true, cell: (r) => size(r.kb) },
          ]}
          rows={data.runtime.flatMap((g) =>
            g.files.map((f) => ({ what: g.what, ...f })),
          )}
        />
        <Generated from="the setup store on the machine that built this page" />
        <p className="provenance">
          Chunks seen in these builds: {[...new Set(lazyChunks)].join(", ")}.
        </p>
      </Section>

      <Section title="Seams a host application can fill">
        <p>
          The engine is designed so an outside application layer can bring its
          own coordinates, snapping, measurement, tools and content loading.
          Each seam is an interface, and the shipped implementation is one
          implementation of it.
        </p>
        <DataTable
          label="Seams for a host application"
          columns={[
            { head: "Seam", cell: (r) => r.seam },
            { head: "What it answers", cell: (r) => r.fills },
            { head: "What ships", cell: (r) => r.default },
          ]}
          rows={SEAMS}
        />
        <p>
          The engine is safe under React&apos;s strict mode: a canvas it draws
          survives create, dispose and create again without the caller doing
          anything (CS-708).
        </p>
        <p>
          There are no placement modes. A tileset's declared CRS says how it
          reaches the body: a geocentric CRS is the identity route, so content a
          host reprojected itself is drawn as delivered, with design coordinates
          from the host's coordinate service. A projected or geographic CRS is a
          coordinate operation, a curvilinear edge fitted per tile. A local CRS
          with a site transform is an affine edge. The mode field is still in
          the code, and goes with the public API review (CS-102).
        </p>
        <Written
          from="the plan 5 spec, sections 7.2, 7.7, 7.9 and 7.10, the design note docs/design/geometry-through-placement-review.md, and the fetch provider and the provider seams in the code (CS-809, CS-810)"
          on="2026-11-24"
        />
      </Section>

      <Section title="Inside the core: the transform graph">
        <p>
          Where content sits decides how it is drawn. A tree of nodes joins it
          to the camera, each edge either affine (a matrix, cheap to recompute
          every tick) or curvilinear (a differentiable function with parameters,
          such as vertical exaggeration or a projection). The core compiles each
          route into one GPU function, and the same route answers picks,
          measurements, accuracy and clips on the CPU, in float64. It is built,
          and the <a href={docsHref("transform-graph")}>Transform graph tab</a>{" "}
          tours it.
        </p>
        <DataTable
          label="Modules of the transform graph"
          columns={[
            { head: "Module", cell: (r) => <C>{r.module}</C> },
            { head: "What it holds", cell: (r) => r.holds },
            { head: "Rule", cell: (r) => r.rule },
          ]}
          rows={GRAPH_MODULES}
        />
        <p>
          These are folders of the core except <C>frames</C>, so one import
          reaches them. The boundary test fails when the transform core imports
          a built-in, or a built-in reaches past the transform core. Curvilinear
          maps are gone as a separate idea: a curvilinear frame is a curvilinear
          node over the content it deforms, and a Moon beside it is not under
          that node, so it isn't curvilinear.
        </p>
      </Section>

      <Section title="Seams for later WebGPU features">
        <p>
          Per-draw constants, draw arguments, geometry submission, bindless
          resources and ray queries each pass through one seam, and a test fails
          naming the line of any bypass. Adopting a later WebGPU feature is
          meant to be a backend swap, not a refactor. The Spec extensions tab
          lists those features and where they stand.
        </p>
      </Section>

      <Section title="Lifetimes and boundaries">
        <p>
          A host embeds the core and registers its own code with it: content
          sources, render features and queries. Two ideas keep that safe. Every
          object has exactly one owner that ends it, and every other link
          between objects either stops working cleanly when its target is gone
          or counts its users. And each piece of registered code sees only a
          narrow object that the engine built for it. This design was proposed
          on 2026-11-25, with its two open questions since answered, and the
          code moves to it one change at a time. The first two bullets are
          built: the engine, a world and a view each end what they hold with{" "}
          <code>dispose()</code>, and a world's tilesets, a view's links and a
          query's view or world end as the bullets say.
        </p>
        <ul>
          <li>
            <strong>One owner for everything.</strong> The engine owns its
            worlds, views and queries. A world owns what is in it: content,
            tilesets, render features, and its copy on the GPU device. Disposing
            anything disposes what it owns, newest first, and nothing can be
            created under something already disposed.
          </li>
          <li>
            <strong>Every other link is a handle or a count.</strong> A view
            shows a world, and a query asks about a view, through handles the
            engine checks each time it uses them. Something that means nothing
            without its target, such as a link between two views, ends with it.
            Resources several users share, such as a canvas several views draw
            into, are counted, and end with their last user. A view whose world
            ends stays and draws only its background until it is given another
            world, and a view that switches worlds starts afresh, with nothing
            kept from the old one.
          </li>
          <li>
            <strong>One way each resource ends.</strong> The engine's objects
            end through their owners. A world's state on the GPU device ends
            with the world. GPU memory is freed only after the work that uses it
            has been submitted. Both devices, WebGPU and WebGL 2, end things the
            same way.
          </li>
          <li>
            <strong>Registered code gets a capability, not the engine.</strong>{" "}
            A content source or render feature receives one frozen object. Every
            function on it is an entry point that copies and checks its
            arguments. It has no getters, no proxies and no way to reach the
            engine's own objects. When its owner is disposed, the object stops
            working. A render feature's shader code crosses as the engine's
            intermediate representation.
          </li>
          <li>
            <strong>Each entry point states its outcomes, in one unit.</strong>{" "}
            What an entry point accepts, the bytes it charges, what happens when
            it refuses a value, and what it does once its owner is gone are
            written on its schema, and the reference table is generated from
            them. Memory is counted in bytes everywhere: a typed array by its
            size, a string at two bytes per UTF-16 code unit. This is built for
            the entry points of content sources and for a render feature's pass
            registration; the other entry points follow.
          </li>
          <li>
            <strong>Declarations are checked where they take effect.</strong>{" "}
            What registered code declares, such as which passes see its draws or
            which device it needs, is enforced at the draw, the pass or the
            device, not on a list at registration.
          </li>
        </ul>
        <Written
          from="the design note docs/design/lifetime-and-boundary.md, checked against the engine's code: the first two bullets as built by CS-1511, the entry points' outcomes where they are built"
          on="2026-12-05"
        />
      </Section>

      <Section title="Threads, jobs, renderers and profiles: built and planned">
        <p>
          These are decisions in the plans, written down and reviewed on
          2026-11-13, and some are now partly built. Each bullet says which part
          is. They matter to a host because they set what the API may and may
          not promise. How far each project has got is counted from the tracker,
          in the table under it.
        </p>
        <ul>
          <li>
            <strong>One API, the engine on either thread</strong> (the
            worker-mode façade, reviewed; work items CS-101 to CS-120). The app
            calls the same API on the main thread. A thin layer either runs the
            engine there or forwards to an engine thread, a worker with an{" "}
            <C>OffscreenCanvas</C>. Commands are ordered messages batched per
            tick. Reads come from a snapshot taken each tick. Queries return
            promises. Code that must run inside the engine, such as a
            curvilinear map, a style or a per-tick callback, loads as a module
            on the engine's thread. The main-thread mode offers no synchronous
            read that the worker mode can't, and the API tests run in both. A
            probe chooses the mode, not browser sniffing, and the host can force
            it with <C>thread: "auto" | "main" | "worker"</C>. Review decisions:
            a closure the engine would run on its own thread is refused in both
            modes, but only once the self-contained function path exists, so
            examples migrate once. HTML overlays are the app's: the engine
            publishes tracked points (pixel, height, visibility) each tick.
            After a lost worker or device the host can call <C>restart()</C>,
            and may opt in to rebuilding the scene from the façade's mirror. The
            façade waits for the public API review, which also designs observed
            value types so that a write such as <C>camera.position.x = 5</C>{" "}
            becomes a command.
          </li>
          <li>
            <strong>Jobs. The first slice is built</strong> (
            <C>packages/core/src/io/Jobs.ts</C>, the design note
            docs/design/job-system.md): priorities, dependencies, cancellation,
            a budgeted apply phase (4 ms by default) and shared memory when
            isolated. Terrain decode completion and the refit fallback run on
            it, and so do the engine's one-off loads: the glare kernel, a star
            map and a sky pack queue below visible content (a fetch never holds
            a CPU slot) and are canceled when the engine is destroyed. A tile's
            content decode is a job too: canceled when the tile is deselected or
            its tileset is destroyed, and put in the upload queue in the apply
            phase, most urgent tile first. The apply phase runs first in each
            tick, so content that arrives between ticks is uploaded in the next
            one. A tileset's JSON is parsed in a job too, by the runtime
            (CS-1437): it comes back as a tile table, and the engine builds the
            tileset's tiles from it in the apply phase, a run of rows at a time.
            The horizon occluder's walk runs on it too, in slices of the apply
            phase's budget, with a share kept for it while tiles stream. The
            occluder always has a floor: the body's lowest stated terrain, 11 km
            below Earth's ellipsoid, drawn as the map exaggerates it, less how
            far a drawn triangle dips below its vertices, so it culls the far
            side from the first tick with no tile loaded. Gardner et al.&apos;s
            2014 deepest sounding of the Challenger Deep is 10,984 ± 25 m at 95%
            confidence, though deeper figures are published (NOAA&apos;s
            accepted maximum is 10,995 ± 10 m, CCOM&apos;s 2011 preliminary
            figure 10,994 ± 40 m, and Vityaz 1957 has 11,033 ± 49 m, an outlier;
            these three are from Wikipedia&apos;s Challenger Deep article, read
            2026-12-05, a secondary source) (
            <Cite id="gardner2014" />
            ). Measured from mean sea level, taken as EGM2008&apos;s geoid 34.36
            m above the ellipsoid there (
            <Cite id="geoidEval" />
            ), it lies about 10,950 m below the ellipsoid: the floor is about 50
            m below it, and 25 m below its 95% limit. A second source has 10,925
            m (<Cite id="fiveDeeps" />
            ), about 110 m above the floor. Neither abstract names the surface
            its depth is measured from; if it were the ellipsoid, the first
            figure&apos;s 95% limit would lie 9 m below the floor. A
            triangle&apos;s dip is bounded on a sphere, exact for an equilateral
            triangle. A walk over the loaded terrain only tightens it, and only
            once the walk completes over tiles that held still under its cap; a
            tile loading there drops it back to the floor. Until then, culling
            near the horizon is looser by the floor's depth, 11 km at 1× and 110
            km under a ×10 exaggeration; a Dyno scenario is planned to measure
            that. A camera move, a map change or an unload drops it back to the
            floor too. Nothing pops. Moving the rest of the engine's background
            work onto it, app jobs and the inspector's Jobs section are planned.
            On its before-and-after runs the tick spacing differed between runs
            of one build by more than between builds, so the slice is not shown
            to change smoothness. What it changes is where work runs, and that
            it is bounded and visible. <C>WorkerPool</C> stays as the transport.
            The scheduler orders work by visible screen-space error, with
            dependencies, cancellation and one main-thread apply phase with a
            millisecond budget. Shared memory is used when the page is
            cross-origin isolated and never required.
          </li>
          <li>
            <strong>Worker groups. Built.</strong> A worker group is a set of
            workers of its own that only the jobs naming it run on. It is
            scheduled by the same priorities and apply phase as the rest, so a
            stalled or failing job in one never takes a decode worker. A group
            belongs to the engine's <C>Jobs</C> and ends with it. The Moon map,
            Slang, the b-rep kernels and b-rep sections each run as a dedicated
            group, and an app group waits for app jobs. The content workers'
            watchdog also covers the app group. It does not cover the dedicated
            groups, whose work can honestly hold a thread for longer.
          </li>
          <li>
            <strong>What is not wired yet.</strong> The viewer runs the Moon
            map's worker in its engine's job system. The b-rep clients and a
            runtime Slang compile take the engine's as an option, which the
            examples don't pass yet; without it, each client runs a job system
            of its own. App jobs have no public way in yet (CS-100).
          </li>
          <li>
            <strong>Loading is refinement.</strong> A scene is interactive at
            once. A card blocks only until something first draws. After that, a
            small chip of fixed size says what still refines. The curvilinear
            map examples show it now, for example "Refining · 12 tiles, 3 fits".
            It blocks nothing. The plan generalizes it: <C>view.refinement</C>{" "}
            lists the active sources (streaming, transitions, shader compiles,
            occlusion feedback, accumulation), and <C>view.converged()</C>{" "}
            resolves when they are done, for screenshots, tests and exports. It
            is reviewed (CS-15): <C>converged()</C> replaces <C>whenReady</C>,
            takes a level (<C>"drawn"</C>, <C>"correct"</C> or{" "}
            <C>"converged"</C>) and deadlines, and a <C>freeze</C> option holds
            the view's selection so fades and fits finish on what has loaded.
            Transitions, pending shader swaps and the resolution governor report
            as sources. Jobs report through <C>JobSpec.refinement</C>. Only the
            chip is built.
          </li>
          <li>
            <strong>A renderer behind each view.</strong> The seam for a second
            renderer, such as a WebGL 2 one, is a renderer behind a view, not a
            GPU backend under one renderer.{" "}
            <strong>The seam, the probe and the option are built</strong> (CS-33
            to CS-35): <C>EngineOptions.renderer</C> takes <C>"auto"</C>,{" "}
            <C>"webgpu"</C> or <C>"webgl2"</C>, the WebGL 2 tier is a chunk of
            its own that WebGPU users never load (
            <C>packages/core/src/webgl2/</C>
            ), and its device is empty: it clears each view to its background
            color and draws nothing else yet. Each view reports what it supports
            in the scene&apos;s terms (<C>view.support</C>): an unmet request
            warns once and falls back, or throws in a strict mode. The plan has
            every renderer draw the globe, terrain, imagery and meshes, with
            named outputs (color, display color, IDs, depth). Those draws are
            planned. <C>GpuDevice</C>, <C>Capabilities</C> and <C>LimitsTier</C>{" "}
            are built into an advanced entry point, <C>cesium/gpu</C>, with{" "}
            <C>gpuOf(engine)</C>, so the main API doesn&apos;t name the GPU
            layer (CS-28). <C>World</C>&apos;s constructor still takes the
            engine&apos;s render context, until CS-107.
          </li>
          <li>
            <strong>Streaming robustness</strong> (CS-16, reviewed).{" "}
            <strong>The fetch and credential provider is built</strong> (CS-809,
            under <C>FetchProvider</C>): every request goes through it, with
            proxies, headers per origin, a hook on each request and response,
            credentials that go only to the source&apos;s own origin or the
            origins they list, and a renewable credential that refreshes after a
            401 and retries once. Each fetch has three timers, and a failure
            carries its status as data.{" "}
            <strong>One request path is built</strong> (CS-1626, from
            CS-1617&apos;s design, <C>docs/design/request-path.md</C>): every
            content fetch goes through one function, which shares one scope per
            content, keeps each resource&apos;s own address and composes the
            keys it inherits when it sends, retries a refused request once after
            a renewal or one answer from the content&apos;s resolver, sends no
            Referer, and shows every URL with its query values elided. A
            credential is headers only: a key a service wants in the query is
            part of the address as given. Workers hold only addresses, and the
            decoders&apos; WebAssembly is fetched through the page. ion&apos;s
            hook is still to come (CS-1618).{" "}
            <strong>Origin health is built</strong> (CS-146): each origin&apos;s
            timers come from what it has delivered, a request is given up only
            when it stops making progress or after 180 s in all, a 429, a 503 or
            a timeout narrows its request window, and a <C>Retry-After</C>{" "}
            pauses it. <strong>Still planned:</strong> retries with backoff
            inside the per-origin retry budget (CS-147). A 404 or 204 on 3D
            Tiles content is empty content and the parent stays drawn. Failed
            tiles get another chance after cool-downs.
          </li>
          <li>
            <strong>Shading input, MaterialX and a WebGL 2 renderer</strong> are
            described on the Shading tab and under Browser compatibility. WGSL
            as the engine&apos;s input is designed, and the WebGL 2
            renderer&apos;s seam is built (above). MaterialX&apos;s front end
            and the renderer&apos;s draws are planned.
          </li>
          <li>
            <strong>Engine profiles</strong> (CS-8, first slices built). The
            plan in <C>docs/superpowers/plans/2026-11-13-engine-profiles.md</C>{" "}
            has the app describe a look, and the engine keep as much of it as
            the device allows. Each feature has a short ladder of cheaper steps,
            including render resolution, multisampling and aerial perspective's
            three methods. Rules are data. Fidelity is automatic unless the app
            pins it. An opt-in governor may change only the render scale. Built
            so far: the device's facts, the catalog, its rules and the resolver,
            the hardware paths chosen in one place, and the reports on each
            view. <C>view.support</C> lists what the view can do on its device,{" "}
            <C>view.effective</C> gives each feature what was asked, what was
            given and the rules behind it, and <C>view.explain(feature)</C>{" "}
            gives one feature's trail. They are resolved again after a resize
            and after device loss. Glare's automatic tier comes from the
            resolver. Notices go to the engine's errors as kind <C>"support"</C>
            ; those that matter warn once, and <C>strict</C> makes them throw.
            The fallbacks that used to be silent are notices now, hard limits
            included (the table below). The inspector has a Profile section that
            shows the device's facts, the paths chosen and each feature as
            asked, given and why. Notices that only record a step taken for cost
            appear there as notes, and the ones that warn appear as warnings.{" "}
            <C>Engine.create({"{ emulate }"})</C> runs a named synthetic device
            (<C>intel-uhd-4k</C>, <C>swiftshader</C>) on the real one by hiding
            what that device lacks, so an app sees its look on weaker hardware;
            the inspector names it, and the engine never keeps it. It can't
            reproduce a slow GPU's timings. The Viewer asks for no world
            capacities of its own: its world takes the engine's defaults within
            the device's limits, and a <C>maxInstances</C> the device can't give
            is reported as a limit notice. The view's options are its look for
            now; resolution and multisampling are next. The GPU types are in the
            advanced entry point, <C>cesium/gpu</C>, with <C>gpuOf(engine)</C>{" "}
            (CS-28).
          </li>
        </ul>
        <p>
          Each support notice the engine raises today. A notice that warns does
          so once in the console for each view (or for the engine), feature,
          kind and step given, unless the host turns warnings off; under{" "}
          <C>strict</C> it throws instead. Every notice is recorded in{" "}
          <C>engine.errors</C> either way, and one that holds for many ticks
          counts once until it lets go.
        </p>
        <DataTable
          label="Support notices"
          columns={[
            { head: "When", cell: (r) => r.when },
            { head: "Notice", cell: (r) => <C>{r.kind}</C> },
            { head: "Console and strict", cell: (r) => r.loud },
            { head: "Effect on accuracy", cell: (r) => r.accuracy },
          ]}
          rows={[
            {
              when: "Glare left to the engine is stepped down for cost (an Intel GPU, a large view, a software adapter)",
              kind: "stepped",
              loud: "Recorded only",
              accuracy: "None: appearance",
            },
            {
              when: "No float32-blendable: translucency's moments are 16-bit, not 32-bit",
              kind: "unsupported",
              loud: "Warns once; throws",
              accuracy:
                "None stated: appearance (moment bias about 6 × 10⁻⁴ instead of 5 × 10⁻⁶)",
            },
            {
              when: "Any other step the app pinned that the device can't run",
              kind: "unmet",
              loud: "Warns once; throws",
              accuracy: "As the feature's class says",
            },
            {
              when: "Ambient occlusion in a view above 4096 × 4096 pixels",
              kind: "limited",
              loud: "Warns once; throws",
              accuracy: "None: appearance",
            },
            {
              when: "A world asks for more draws, transforms, materials or instances than one storage binding holds",
              kind: "limited",
              loud: "Warns once; throws, and no world is made",
              accuracy: "None: content past the capacity isn't added",
            },
            {
              when: "A world's imagery needs more slices than one texture array holds on the device",
              kind: "limited",
              loud: "Warns once; throws",
              accuracy:
                "Imagery resolution: tiles short of slices draw coarser imagery",
            },
            {
              when: "Growing a world's imagery slices runs out of GPU memory",
              kind: "limited",
              loud: "Warns once; throws",
              accuracy: "Imagery resolution, as above",
            },
            {
              when: "A tileset over its cache budget raises its screen-space error",
              kind: "limited",
              loud: "Warns once; throws",
              accuracy:
                "Tiles refine less than asked, by the ratio of the raised error to the asked one",
            },
            {
              when: "Off-screen shadow casters load coarser to fit a tileset's budget",
              kind: "limited",
              loud: "Warns once; throws",
              accuracy:
                "Shadows from off-screen content come from coarser tiles",
            },
          ]}
        />
        <Written
          from="the overall plan, sections 13.41 and 13.43, the plans for engine profiles, the worker-mode façade, refinement and streaming robustness, and the code under packages/core/src/webgl2, packages/core/src/io/fetchProvider.ts, packages/core/src/io/requestPath.ts and packages/core/src/profile, the design note docs/design/request-path.md; the support notices from packages/core/src/profile/rules.ts, packages/core/src/profile/limits.ts and packages/core/src/scene/engineLimits.ts; the occluder's floor from packages/core/src/globe/bodyOccluder.ts and packages/core/src/scene/Body.ts"
          on="2026-12-05"
        />
      </Section>

      <Section title="The styling runtime">
        <p>
          Styles, generated geometry and labels are to be planned by a shared
          styling runtime: a component written in Rust and compiled to
          WebAssembly, which turns any styling language into work a viewer runs
          on its own job system and GPU (the design note{" "}
          docs/design/styling-runtime.md). Its workspace exists, at{" "}
          <C>cesium-runtime/</C> in this repository for now, with crates for its
          math, the runtime&apos;s private style tree, a front end over it for
          each styling language (empty so far), the shader module for trusted
          engine and host shaders, the styling runtime and a new 3D Tiles
          decoder, and moves to a repository of its own later. A test fails when
          a crate depends upward or a front end depends on the runtime.
        </p>
        <ul>
          <li>
            The engine uses only the runtime&apos;s built WebAssembly package,
            at a pinned version, and never its source; a test fails on an import
            from the engine&apos;s packages into the workspace.
          </li>
          <li>
            The engine&apos;s worker pool loads the package&apos;s job types
            into each worker. One trivial job, scaling a column of numbers, runs
            there end to end on transferred buffers, with no shared memory.
            Nothing styles through the runtime yet.
          </li>
          <li>
            Text jobs are its first real work. One shapes each label&apos;s text
            with a font the caller gives it and writes the label&apos;s
            candidate positions (eight around a point, or one along a line) and,
            for a label along a line, a window of up to 16 simplified vertices
            of that line. Another turns a font&apos;s outlines into a glyph
            table of quadratic curves. They take and answer plain columns of
            numbers, in em where a length depends on the font, so nothing in
            them is specific to a renderer. The shaper is harfrust, a Rust port
            of HarfBuzz (MIT), reviewed with every crate under it. A font comes
            as bytes from the caller; the tests use Noto Sans (SIL Open Font
            License) cut to Latin, which ships nowhere yet. A glyph table is
            capped at 2²² curves and 2²³ outline points, and refused by name
            past either, which bounds its memory but not its time: the font
            reader allows each glyph a million PostScript operations, and they
            need not draw anything, so a hostile font of 65,535 glyphs can ask
            for tens of billions of operations. Nothing stops that but the
            worker pool&apos;s watchdog, which ends a worker that hasn&apos;t
            answered for 30 seconds; building the table only for the glyphs a
            request names is the planned fix. A label is one run in one
            direction: there is no bidirectional reordering or line breaking
            yet. With the shaper the module is 1,286,639 bytes (374,476
            brotli-compressed), built with no wasm-opt, about three quarters of
            it the shaper and its font reader, and no budget is set (CS-2004).
            The job names and their packet format are provisional: the styling
            pipeline&apos;s design reshapes them as its stages once the
            collision stage&apos;s data layouts are specified.
          </li>
          <li>
            The package ships inside <C>@cesium/core</C> as two files, the
            WebAssembly module and its job types. Each worker imports the job
            types when the pool first asks for the runtime; the module is
            fetched, through the page&apos;s request provider, and compiled once
            for the whole pool by the first job that needs it, and every worker
            instantiates that compiled module; a job can&apos;t name another
            module. No size or start-time budget is set; Dyno&apos;s{" "}
            <C>stylingRuntime</C> harness records both.
          </li>
          <li>
            One math crate holds the runtime&apos;s math: sines, logarithms and
            the rest through one pinned library, pxfm, and, since the
            owner&apos;s answer to CS-1821, ellipsoids (geodetic and Earth-fixed
            coordinates, with the engine&apos;s height correction) and the
            east-north-up frame, ported from the engine&apos;s own. The engine
            keeps its TypeScript for calls in its own loop; a record of 1,812
            inputs and the runtime&apos;s answers checks the two against each
            other in the engine&apos;s tests, with no Rust needed. On those
            inputs they agree bit for bit wherever both use only arithmetic and
            square roots, and otherwise within stated bounds of a few units in
            the last place, about 6 nanometers at Earth&apos;s surface, since
            the engine takes its sines from JavaScript. That is a sample, not a
            guarantee. No runtime job uses the ellipsoid yet; geodesics,
            projections and inertial reference frames come later.
          </li>
          <li>
            The runtime defines the decoded tile, the one tile output every
            viewer is to read for every source: meshes, accessors, feature IDs
            and property tables in one buffer, shaped as glTF and its feature
            metadata extensions are, with a float64 origin per tile, positions
            as float32 offsets from it, and the source&apos;s own float64
            coordinates beside them where a source has them. It is a versioned
            payload format, and a viewer reads it in place: its parts are
            offsets in the buffer, never addresses, and the buffer stays where
            it is until the viewer releases it. Sources are read by the host:
            the runtime says which bytes it needs, and the host fetches them
            with its own credentials and feeds them in. Every count a source
            states is checked against a named limit before anything is allocated
            for it. Two readers exist: Mapbox Vector Tiles by URL template, and
            PMTiles archives of them by byte range, following leaf directories
            through an index the host holds. Their protobuf and archive parsing
            is the runtime&apos;s own, bounded code; gzip&apos;s DEFLATE stream
            goes to one third-party crate, miniz_oxide, taken after a recorded
            security review, with each output&apos;s size refused past a stated
            limit before anything is inflated. Polygons come out as their rings,
            not yet as filled triangles. Tests run both on tiles and an archive
            written from the specifications, with hostile inputs refused by name
            and thousands of seeded damaged ones refused or decoded without a
            panic, and on worker threads in the module. A test archive reads
            through every step too. No engine source uses them yet.
          </li>
          <li>
            The runtime parses a 3D Tiles tileset&apos;s JSON in a job and
            flattens its tree into the tile table, another versioned payload
            format: one column per field, breadth first, and a string table, in
            one buffer that crosses to the page transferred. Its JSON parser is
            the runtime&apos;s own, with no third-party crate, and reads what
            the page&apos;s <C>JSON.parse</C> reads. The engine builds its tiles
            from the table and no longer parses tileset JSON on the page; a test
            decodes every tileset among the engine&apos;s test fixtures both
            ways and gets the same tiles. A worker gives a large decode&apos;s
            memory back: after a job that leaves the module&apos;s memory past
            64 MiB, it makes a fresh instance for the next job. Dyno&apos;s
            large-tileset scene, a synthetic external tileset of 349,525 tiles,
            measures the load.
          </li>
          <li>
            Every value a source ties to time, availability included, goes in
            the runtime&apos;s time side channel, not in its tiles, since the
            owner&apos;s answer to CS-1788. The channel is a third versioned
            payload format of plain columns: each object&apos;s availability as
            intervals, and each property&apos;s constants, values over intervals
            and samples, with CZML&apos;s interpolation (linear, Lagrange and
            Hermite) and extrapolation. A job evaluates it at a scene time and
            returns columns: whether each object is available, and each
            property&apos;s value per object, with a status that says why a row
            has none. The runtime counts one evaluation&apos;s work when it
            reads a channel and refuses one past a named limit, so a crafted
            channel can&apos;t make a tick take seconds. Times are TT seconds,
            so the channel reads no leap-second table. The interpolation is
            CesiumJS 1.x&apos;s, operation for operation: a record of the
            runtime&apos;s answers is checked against 1.x&apos;s own sampled
            properties, bit for bit on plain values and within 2⁻⁵⁰ on
            rotations, and against the engine&apos;s time intervals, bit for
            bit. Three 1.x bugs aren&apos;t copied, and the record shows each.
            Positions in an inertial reference frame are refused by name until
            the runtime converts them. No reader writes a channel yet, and the
            engine doesn&apos;t use it yet.
          </li>
          <li>
            The runtime has a client tiler for sources that come untiled, such
            as one large GeoJSON file: it reads the source once and cuts it into
            a tile tree on the engine&apos;s geographic quadtree, or on Web
            Mercator&apos;s, then each tile on demand from its parent&apos;s
            share. A tile&apos;s content reaches a buffer past its edge, is
            simplified to its level&apos;s tolerance, and leaves out lines and
            rings too small to see at that level. Below a tiled source&apos;s
            last level it cuts deeper tiles from the last one, with no new
            detail. Its tests build whole trees on generated data and check that
            every tile is exactly what cutting the whole source there gives,
            that neighbors agree where they meet, and that a feature inside a
            tile is in one of its children. No reader uses it yet, so it writes
            no decoded tiles of its own, and it doesn&apos;t handle the
            antimeridian: a reader splits a feature that crosses it first.
          </li>
          <li>
            The workspace is designed to move to its own repository. Until then
            it ships only inside <C>@cesium/core</C>, with no public name or
            version of its own, and a test keeps it free of imports from the
            rest of this repository.
          </li>
          <li>
            Native hosts reach the same job types and plain-data payloads
            through a C interface: a static library and a header generated by
            cbindgen and committed, with a check that fails when the exports
            change without it. Inputs are borrowed for a call, results are the
            runtime&apos;s until the host releases them, and errors come back as
            a status and a message. Every export catches a panic, so none
            crosses into the host. The interface, each payload format and each
            layout the styling stages write carry their own version: a minor
            version only adds, and another major version is refused by name. A C
            program runs the trivial job through it on macOS; Windows is not yet
            run.
          </li>
        </ul>
        <Written
          from="the design notes docs/design/styling-runtime.md, docs/design/cesium-runtime-shared-math.md, docs/design/outside-sources-in-cesium-runtime.md and docs/design/styling-pipeline.md, cesium-runtime/README.md, cesium-runtime/wasm/README.md, cesium-runtime/crates/c, cesium-runtime/crates/decoded-tile, cesium-runtime/crates/source, cesium-runtime/reviews/source-readers.md, cesium-runtime/crates/text, cesium-runtime/crates/tiler, cesium-runtime/crates/tiles and cesium-runtime/crates/time-channel"
          on="2026-12-07"
        />
      </Section>

      <Section title="The work, by project">
        <p>
          The work items in <C>work/</C>, one file per item, grouped by project;
          each project is a plan reviewed by the owner on 2026-11-13. Items list
          order and dependencies only. The state of each project is counted from
          its items when this page is built, so it moves when the tracker does.
          "Built" means every item is done; a project with some items done is
          partly built, and the count says how many.
        </p>
        <DataTable
          label="Work by project"
          columns={[
            { head: "Project", cell: (r) => r.m },
            { head: "What", cell: (r) => r.what },
            { head: "State", cell: (r) => <ProjectState id={r.id} /> },
          ]}
          rows={[
            {
              id: "CS-8",
              m: "CS-8 Engine profiles",
              what: "Facts and personas, the catalog and resolver, wiring into Engine and View, features, the inspector, the gpu entry point, the Viewer's defaults, then the WebGL 2 and worker hooks (CS-20 to CS-31).",
            },
            {
              id: "CS-10",
              m: "CS-10 Shading and styling input",
              what: "WGSL as the engine's input, validated; the engine's writer for each renderer; cesium-runtime's private lowering of the styling languages. Its first slices (CS-48 to CS-54) are the route compiler's private IR.",
            },
            {
              id: "CS-9",
              m: "CS-9 The WebGL 2 renderer",
              what: "The shader route spike, the seam, first draws, the globe, lighting, styles and curvilinear maps, picks and user code, the atmosphere and further steps (CS-32 to CS-47). The browser research (CS-43) is done and ordered the further steps.",
            },
            {
              id: "CS-12",
              m: "CS-12 The job system's ports",
              what: "The first slice (CS-86), then CS-87 to CS-100 move existing work onto it.",
            },
            {
              id: "CS-14",
              m: "CS-14 Level-of-detail transitions",
              what: "Coarsening and 3D Tiles both ways, then measurement and the options it decides (CS-121 to CS-133).",
            },
            {
              id: "CS-11",
              m: "CS-11 Live MaterialX graph editing",
              what: "A gallery example (CS-70 to CS-85); after its graph's lowering to WGSL (CS-63) and noise as a WGSL module (CS-64).",
            },
            {
              id: "CS-15",
              m: "CS-15 Refinement and convergence",
              what: "view.refinement, converged(), and the loop's reasons (CS-134 to CS-143).",
            },
            {
              id: "CS-16",
              m: "CS-16 Streaming robustness",
              what: "Streaming robustness and request options (CS-144 to CS-158). The fetch and credential provider (CS-809) was built under another project, so this count leaves it out.",
            },
            {
              id: "CS-13",
              m: "CS-13 The worker-mode façade",
              what: "The protocol table, the public API review (CS-102), then the façade and worker mode (CS-101 to CS-120).",
            },
          ]}
        />
        <Generated
          from={
            <>
              <C>work/projects</C> and <C>work/items</C>, counted by state
            </>
          }
        />
        <Written
          from="the work items in work, for what each project covers"
          on="2026-11-23"
        />
      </Section>

      <Section title="Content sources as modules">
        <p>
          Every kind of content will load through one interface,{" "}
          <C>ContentSource</C>: 3D Tiles, the globe's terrain and imagery, glTF
          files, vector tiles, Esri services, USD, and sources an application or
          its host writes. Each is a module, so an app pays only for the sources
          it imports (the design note docs/design/content-source-seam.md). The
          seam's core is built, as experimental API, and glTF files are the
          first format behind it; 3D Tiles and the globe follow.
        </p>
        <ul>
          <li>
            A source decides what to load: a tree chosen by view, a whole asset,
            tiles chosen by what they land on, or changes pushed to it. The
            engine decides how much any source may load, from one budget shared
            by all of them.
          </li>
          <li>
            A source sees only what the engine hands it: requests through the
            host's fetch and credential provider, decode on the worker pool, and
            sinks that take meshes, images, vector features and points as plain
            data. So the same source runs on the main thread or in a worker, and
            a host can supply its own services underneath.
          </li>
          <li>
            Where an asset lives is a separate interface: a resolver turns a
            reference (a URL, an ion asset, a host's own ID) into a location,
            credentials, credits and a kind. ion is one resolver among others.
          </li>
          <li>
            Built (CS-269, docs/design/content-profiles.md): the Viewer's
            default content is a profile, a list of references by role (the
            globe's terrain and imagery, the night lights, the Moon's map) plus
            the resolvers they need. ion is one profile, passed as{" "}
            <C>
              content: ionProfile({"{"} token {"}"})
            </C>{" "}
            from its own entry; a host application's own content service is
            another. So there is one <C>Viewer</C> class, built one way, that
            knows no provider, and a Viewer given no profile shows the ellipsoid
            and the star and Moon maps it ships and makes no content request. A
            profile's resolvers are asked first for its Viewer's opens and are
            never added to the engine, so two Viewers with two profiles share
            one. A provider writes its resolver with <C>defineResolver</C>,
            whose results come in through the trust boundary, a credential kept
            by a brand only the engine's own class gives, and proves it with the
            conformance kit, <C>checkResolver</C>: references, the result,
            addresses as given, relative references, credentials renewing after
            a 401, credits, cancellation, errors that carry no secret, names and
            no reach to the network. A resolved asset can carry the fetch
            provider its content uses (CS-1564): every request of that content,
            a worker&apos;s included, goes through it, and no other
            content&apos;s request does, so a provider&apos;s files are
            reachable only from content opened with it. Still designed, not
            built: a folder on disk as a third kind of profile, the first user
            of that provider. A folder the user picks or drops, or one that a
            desktop or server host reads from disk itself, is served by a fetch
            provider that its resolved asset carries for that content alone.
            Every relative reference inside a tileset resolves inside that
            folder, and the folder's files are served only to requests named
            from inside it, so content from elsewhere, even a remote tileset the
            folder's own tileset names, can't read them. Tokens belong to
            resolvers, never to references. Every request the engine makes, for
            any kind of content, goes through one path; how that path works is
            still being designed. A content URL goes out as its service gave it,
            except that a proxy the host hasn't trusted with credentials gets it
            without known key parameters. Its only other change: a child on the
            same server, or a terrain or imagery tile built from a template,
            when it is on the root's server or one of the template's own
            subdomains, takes the root's query keys it lacks. The engine adds
            authority only in request headers, sent only to the servers it is
            meant for and renewed once after a 401. How a service renews or
            expires its keys isn't the engine's: when a request is refused, an
            adapter for the service the content came from, or the host's own,
            answers one hook, and the engine retries once. Unless the host says
            otherwise for a server, engine requests send cookies only to the
            page's own server, which the host already trusts, and send no
            Referer. Every URL the engine shows, in an error, a warning or the
            inspector, has its query values hidden, and no header value is ever
            shown; the page's own resource timing still sees full URLs, which no
            engine can prevent. The names are experimental until the API review.
          </li>
          <li>
            Content has a name its host or resolver declares (a dataset's ID,
            say): letters, digits and a few marks, its parts joined with a
            colon, with no slash and no @. The engine adds nothing to a name,
            and no URL, authority with a path, or path of several parts fits the
            grammar. Content with none gets a random name for the session, with
            nothing from its kind, its URL or its options in it, and the engine
            says when it opens it that its IDs last for this session only. So
            the engine puts nothing from where content lives into any name, ID,
            change set or message, and a test that runs twice with every part of
            the location different finds every output the same. The engine's own
            messages name content by its kind and a number, never by its name or
            its keys. Everything a source writes carries a stable ID in two
            parts: a feature ID, the source's own key for the feature projected
            in the content's name, the same wherever, however often and in
            whichever run content of one declared name is opened; and an
            instance ID for each placement, which its draws carry and which is
            never its feature ID. The key is the address: edits and labels are
            set by key and reach every placement, and hosts save keys rather
            than IDs until the API review settles the IDs' encoding.
          </li>
        </ul>
        <p>
          What is already built, and tested, is what makes the split cheap:
          streaming reaches the engine only through <C>TilesetHost</C> and{" "}
          <C>DrawSink</C>, the core's files are in tiers (<C>gpu</C>,{" "}
          <C>renderer</C>, <C>webgl2</C>, <C>scene</C>, <C>content</C>) that the
          boundary test enforces, and draw records, compiled styles and queries
          are plain data. The bundle check measures what an app with no tilesets
          pays today, as the baseline the modules are checked against. Stable
          IDs are built as well: a pick, a ray hit and an ID image all name a
          feature by a 64-bit hash of what it is (its item, its source, its
          content and feature), never by the order it loaded in, with labels by
          taxonomy beside it.
        </p>
        <p>
          The seam's core is in <C>packages/core/src/source/</C>, and its tests
          use an in-memory source with no network:
        </p>
        <ul>
          <li>
            A kind is registered by module URL, and its decoders load by URL
            into every worker of the pool. <C>engine.open(ref)</C> resolves a
            reference, picks the kind and opens the source, and{" "}
            <C>world.add(content)</C> places it. One content can be placed
            several times in its world; each placement draws everything its
            source wrote, with its own instance IDs.
          </li>
          <li>
            The budget arbiter takes every source's wants each tick (a class:
            now, refine or prefetch; a benefit; a cost in bytes; an origin) and
            grants per origin and over one byte budget, class first. So one
            source's prefetch no longer holds an origin's requests, or the
            shared bytes, while another's visible tiles wait.
          </li>
          <li>
            Sinks take images, vector features, points and rows for a render
            feature as plain columns, each row with its feature ID and each
            batch with its credits. Drawing what the image, feature and custom
            sinks hold comes with the sources that write them.
          </li>
          <li>
            A source sees its world's scene time (UTC seconds since 1970, the
            clock picks and camera records read) and wall time apart. It pushes
            invalidations, feature changes and time-stamped samples. A feature
            change is applied to what is loaded or turned into an invalidation,
            and the engine holds nothing else of it: for a new feature to show,
            its source invalidates the tile that holds it, and serves content at
            or past what it pushed. Each push is checked once, as it arrives:
            one of a known kind that is malformed in any way, or a queue that
            overflows, becomes an invalidation of everything, so the source
            reloads and nothing is lost. The engine applies them in its apply
            phase, and on a stepped clock samples wait for their scene times, so
            a replayed feed gives the same rows. The engine never polls; a
            source may check its own server on an interval it declares and push
            what changed.
          </li>
          <li>
            A glTF or GLB file is the engine's own kind, <C>gltf</C>:{" "}
            <C>
              engine.open({"{"} url: "model.glb" {"}"})
            </C>{" "}
            opens it, with where it goes (a matrix, or a longitude and latitude
            in degrees and a height in meters above the WGS 84 ellipsoid) as
            plain options, and <C>world.add</C> places it. It decodes on the
            worker pool with the parser 3D Tiles content uses, and hands the
            decoded model to the engine's model sink, which uploads its meshes,
            materials and textures once and draws it in every item. Its draws
            are named by the file's nodes and primitives, so each feature its{" "}
            <C>EXT_mesh_features</C> IDs mark has a stable ID that a pick
            returns, the same when the file is opened again under its name.{" "}
            <C>engine.loadModel</C> stays as shorthand for a model the app
            places itself. Animations, its lights and references to other files
            that load by view aren't loaded through it yet.
          </li>
          <li>
            For editing: write capabilities (every source is read-only for now),
            change sets with patch updates, per-operation versions and typed
            conflicts, each feature named by the source's own key with the
            engine's ID beside it, so a server that knows only its own keys can
            write and read one, serialized as JSON in an experimental 0.x
            format; and an edit layer that hides, replaces and inserts features
            by the source's key, in every placement, and holds its edits when
            content reloads.
          </li>
        </ul>
        <p>
          A boundary test keeps the seam's types free of GPU types and of the
          engine's and the renderer's classes, and a seam test fails on any file
          under a source module that imports them.
        </p>
        <p>
          Content the engine doesn't draw itself, Gaussian splats first, comes
          with a renderer half: a render feature, in{" "}
          <C>packages/core/src/render/features/</C>. It's experimental API until
          the API review.
        </p>
        <ul>
          <li>
            A feature registers its passes in named slots, and the engine places
            each slot in a view's passes, in one place. The <C>opaque</C> and{" "}
            <C>translucent</C> slots and the post slots (<C>scene</C>,{" "}
            <C>exposed</C>, <C>display</C>) work today. The <C>ground</C> slot
            (onto terrain and other receivers) and the <C>overlay</C> slot (over
            the scene, after tone mapping) are named and refused until the
            engine has their passes. When the ground slot opens, it takes only
            the engine's built-in kinds.
          </li>
          <li>
            A feature registers over a live world of its engine, on a WebGPU
            device, and the world contains it: it ends with the world, or with
            its own <C>dispose()</C>. It is handed the rows that content placed
            in its world writes to the custom sink named by its ID.
          </li>
          <li>
            A feature must declare whether it writes the ID image, how rays meet
            it, and whether it casts shadows. Nothing is defaulted, and the
            engine holds it to what it says: a feature that isn't picked or
            doesn't cast shadows draws only blended triangles, which the pick
            and shadow passes never draw, and no lines, which the engine draws
            with the opaque surfaces whatever their material. Rays pass through
            a feature that says they skip it.
          </li>
          <li>
            A feature reaches the GPU only through the same seams as everything
            else. What it hands the engine is plain data, copied and checked
            once; the engine builds its post stages itself. Its shaders are
            WGSL, produced or validated, never Slang that the engine compiles in
            the page; the engine's own features keep Slang.
          </li>
          <li>
            A splat feature is picked where the opacity, added up front to back,
            first reaches 0.5. Splats behind the nearest opaque surface don't
            count. The pick reports its coverage, the share of the pixel that
            the picked object makes up, and the objects with the most weight
            there.
          </li>
          <li>
            Still to come: the ground and overlay passes, and rays that ask a
            feature's own ray adapter.
          </li>
        </ul>
        <Written
          from="the design notes docs/design/content-source-seam.md and docs/design/content-profiles.md, the stable IDs in packages/core/src/scene/identity.ts, the seam in packages/core/src/source/, the glTF kind in packages/core/src/gltf/, and render features in packages/core/src/render/features/"
          on="2026-11-29"
        />
      </Section>

      <Section title="Designed: content as keyed components">
        <p>
          The content-source seam has a model now, designed and not yet built.
          It comes from what a host application asks of the seam: keys it can
          make itself, attributes that arrive after the geometry, exact
          geometry, one way to place content, and answers that improve. Two
          ideas cover all of them.
        </p>
        <ul>
          <li>
            Content is keyed components. A feature is a key: its content&apos;s
            name and the source&apos;s own text for it. Everything else attaches
            to the key, from any source, at any time, each piece with one
            declared owner: its geometry in one or more representations (a mesh,
            an exact B-rep), its attribute columns, its placement, and state the
            host keeps for it. A source&apos;s schema says which property keys a
            feature, that a 64-bit integer ID becomes its decimal text, with one
            spelling, so a host makes the same key, and which columns give
            labels.
          </li>
          <li>
            The schema grows without reloading. Columns declared late are there
            from the start, empty until a push fills them by key. Category
            values grow by appending, and a host sets each category&apos;s
            visibility and overrides as style inputs, designed to need no
            recompiling. Any other schema change reloads the content.
          </li>
          <li>
            A source can add components to another source&apos;s features, by
            the other content&apos;s declared name, without wrapping it: the
            engine joins them by key as tiles load. Each component&apos;s owner
            answers queries for it and takes edits to it.
          </li>
          <li>
            Every answer has a declared accuracy and may be refined. Which
            representation a view draws, what a query by key returns (a local
            answer first, then the source&apos;s or the host server&apos;s), and
            how accurately a reference frame places content all follow one rule:
            the engine holds its best answer with its stated accuracy, takes a
            better one when it comes, and falls back under the shared budget. An
            accuracy nobody declared is unstated, never inferred.
          </li>
        </ul>
        <p>
          Every new way in for a source&apos;s data is checked once at the
          engine&apos;s boundary, with what it costs in bytes and what a refusal
          does stated on its schema. The model is logical. A tile&apos;s rows
          stay together for the GPU, as a projection of the joined components,
          and the engine is not a general database. Two measurements through
          Dyno decide whether it holds: what the join costs as tiles load, and
          what each resident feature&apos;s key costs in memory. The design
          lists the work in order and the questions it puts to the owner.
        </p>
        <Written
          from="the design note docs/design/content-source-seam.md, its section on the model (CS-1338)"
          on="2026-11-28"
        />
      </Section>

      <Section title="What a style can read from the viewer">
        <p>
          A shared styling runtime is to plan styles for any viewer (the design
          note docs/design/styling-runtime.md). The values a viewer hands a
          style are one declared interface, and it exists in the engine now,
          ahead of the runtime. Each input has a name, an IR type, a unit, a
          rate (where it varies), a cadence (when it changes: on load, on a
          camera move, every tick, or on a write) and a side (CPU, GPU or both),
          so the runtime re-runs only what a change affects.
        </p>
        <ul>
          <li>
            The first entries are the camera (position in meters in the
            world&apos;s body-fixed reference frame, direction, field of view,
            viewport), view scale (meters per pixel and the map scale), time
            (UTC seconds, the scene clock&apos;s), terrain heights (meters above
            the body&apos;s ellipsoid, WGS84 for the Earth) and gradients
            (meters per meter, east and north), and the per-feature state
            columns, each typed by its column.
          </li>
          <li>
            Terrain is sampled by jobs on the engine&apos;s workers, and every
            step per point runs there: one job finds each point&apos;s finest
            loaded tile from an index of tile addresses, and a second reads only
            the tiles the points use, each sent once, for the height, the slope
            and the clip regions. The main thread builds the index and copies
            those tiles; it does nothing per point. The answers are those of a
            height query.
          </li>
          <li>
            The declaration is versioned: a minor version only adds, another
            major version is refused, and a style that reads an input the viewer
            doesn&apos;t declare or supply, or reads one in another type or
            unit, is refused naming the input. It is experimental (0.1) and not
            public API; the API review settles its public form.
          </li>
        </ul>
        <Written
          from="the design note docs/design/styling-runtime.md, section 4.3, and packages/core/src/styling/VIEWER-INPUTS.md"
          on="2026-11-25"
        />
      </Section>
    </Page>
  );
}
