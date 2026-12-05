import { TextField } from "@mui/material";
import { Tabs } from "@stratakit/structures";
import { useMemo, useState } from "react";
import { count, data } from "../data.ts";
import {
  C,
  CodeBlock,
  DataTable,
  Generated,
  Page,
  Section,
  Written,
} from "../parts.tsx";
import { snippetText } from "../snippets.ts";
import { docsHref } from "../nav.ts";

const ENTRY_LABEL: Record<string, string> = {
  ".": "core",
  time: "time",
  frames: "frames",
  crs: "crs",
  measure: "measure",
  ui: "ui",
  gpu: "gpu",
  brep: "brep",
  caps: "caps",
  georeference: "georeference",
  geometry: "geometry",
  transforms: "transforms",
};

const ENTRY_PATH: Record<string, string> = {
  ".": "cesium",
  time: "cesium/time",
  frames: "cesium/frames",
  crs: "cesium/crs",
  measure: "cesium/measure",
  ui: "cesium/ui",
  gpu: "cesium/gpu",
  brep: "cesium/brep",
  caps: "cesium/caps",
  georeference: "cesium/georeference",
  geometry: "cesium/geometry",
  transforms: "cesium/transforms",
};

const KINDS = ["class", "function", "const", "interface", "type"];

const PRINCIPLES = [
  "Creation is asynchronous, and nothing has a ready flag: engine.whenReady(view) is the one promise for the first correct frame.",
  "No update(frameState) contract: objects register with the world, and changes mark them dirty.",
  "Ownership is explicit: dispose(), and using where the language has it.",
  "Engine, World and View are separate, with any number of views per engine.",
  "Content is apart from being in the scene: engine.loadTileset gives the content, and world.add draws it, as often as asked.",
  "Where content sits in the transform graph decides how it is placed, reprojected and deformed. There are no modes and no regions.",
  "The core touches no DOM. A smoke test runs it in a worker with an OffscreenCanvas.",
  "Math works on typed arrays, with required out parameters.",
  "Shaders extend through a versioned WGSL-level contract, with Slang as the first-class authoring language.",
  "UI and widgets live outside the core, and camera controllers are replaceable modules.",
];

function NameList({ entry }: { entry: string }) {
  const source = data.surface.entries.find((e) => e.entry === entry);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (source?.names ?? []).filter(
      (n) => q === "" || n.name.toLowerCase().includes(q),
    );
  }, [source, query]);
  return (
    <>
      <div className="api-tools">
        <TextField
          size="small"
          label={`Search ${ENTRY_LABEL[entry]}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span aria-live="polite">
          {shown.length} of {source?.total ?? 0} names
        </span>
      </div>
      {shown.length > 0 ? (
        <ul className="api-names">
          {shown.map((n) => (
            <li key={n.name}>
              <C>{n.name}</C>
              <span className="api-kind">
                {n.kind}
                {n.tier !== "-" ? `, ${n.tier}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No name in this entry point contains that text. Try a shorter one.
        </p>
      )}
    </>
  );
}

export function Api() {
  const [selected, setSelected] = useState<string | null | undefined>(
    "entry-.",
  );
  const untiered = data.surface.tiers["-"] ?? 0;
  return (
    <Page
      tab="api"
      title="Public API"
      lede={
        <>
          {count(data.surface.total)} exports across{" "}
          {data.surface.entries.length} entry points. The map below is read from{" "}
          <C>api/surface.txt</C>, which a test keeps in step with the code, so
          reviewing a change to the API means reading a diff of that file.
        </>
      }
    >
      <Section title="In brief">
        <CodeBlock language="ts" code={snippetText("quick.next.ts")} />
        <p>For more control, the engine directly:</p>
        <CodeBlock language="ts" code={snippetText("engine.next.ts")} />
        <p className="provenance">
          These compile against the real types as part of a test, and most
          options are left out.
        </p>
      </Section>

      <Section title="Starting the engine">
        <p>
          Startup gives three promises, and each answers a different question:
        </p>
        <ul>
          <li>
            <C>Engine.create</C> resolves once the engine can draw a first
            frame: the device is open, and the pipelines the sky, the globe and
            plain meshes are drawn with are made. On WebGPU, the rest of the
            engine&apos;s pipelines (lines, point sets, instances, patch draws
            and translucency) and the kernels of features a first frame
            doesn&apos;t show (ambient occlusion, FXAA, overlays, picks, ray
            casts, culling by occlusion and the tiles&apos; occlusion queries,
            point sets, patch draws and translucency) compile after it. They
            start once the content workers answer, or a second after{" "}
            <C>create</C>, so they don&apos;t compete with the workers&apos;
            start. A draw, a feature, a pick or a ray cast that needs one of
            them waits until it is made, and is never drawn with a stand-in.
            Until culling by occlusion&apos;s kernels are made, a view culls by
            its frustum alone, which shows the same visible surfaces.
          </li>
          <li>
            <C>engine.pipelinesReady</C> resolves once every pipeline the engine
            makes at startup is made, those too, so it can&apos;t resolve before
            the later ones start. It rejects if one fails to compile, with the
            message of the <C>&quot;pipeline&quot;</C> error that names it in{" "}
            <C>engine.errors</C>, even one the page never uses (the ambient
            occlusion kernel on a page that never turns it on, say), and if the
            device is lost first. If the engine is destroyed first it rejects
            with an <C>AbortError</C> (a <C>DOMException</C>, as an aborted{" "}
            <C>fetch</C> does): test <C>error.name</C>, never the message, and
            catch it where an effect&apos;s cleanup can destroy the engine under
            an <C>await</C>. On WebGL 2, nothing compiles after <C>create</C>,
            so it resolves at once. Pipelines made when first used, such as the
            post stages and custom shaders, aren&apos;t in it. Few pages need
            it, because each draw waits for its own pipelines. It is
            experimental.
          </li>
          <li>
            <C>engine.whenReady(view)</C> resolves once a view&apos;s frames
            show what its world&apos;s draws should, including the draws and the
            view&apos;s features (ambient occlusion, FXAA, overlays,
            translucency) that waited for a pipeline. A page that keeps a
            loading indicator up until its first frame is right waits for this
            one. Culling by occlusion isn&apos;t waited for, so a capture that
            must match another bit for bit awaits <C>pipelinesReady</C> too. It
            rejects with an <C>AbortError</C> too if the engine, the view or the
            view&apos;s world is destroyed first, or already was, so no wait
            stays pending after a destroy and none leaves a listener or a timer
            behind.
          </li>
        </ul>
        <p>
          A pipeline that fails to compile doesn&apos;t stop the others: its
          draws are never drawn, or its feature stays off, the failure is in{" "}
          <C>engine.errors</C>, and <C>whenReady</C> still resolves.
        </p>
        <Written
          from={
            <>
              <C>packages/core/src/scene/Engine.ts</C> and{" "}
              <C>packages/core/src/gpu/laterPipelines.ts</C>
            </>
          }
          on="2026-12-02"
        />
      </Section>

      <Section title="Every asynchronous call settles">
        <p>
          Every promise the engine and its views, worlds and tilesets give
          resolves or rejects: <C>Engine.create</C>, loads, picks, readbacks,
          ray casts and height samples, waits, and the jobs its workers run.
          That holds on success, on failure, on cancellation and on teardown, so
          a page never waits on a promise that can&apos;t end. The contract is
          stated once, in <C>Engine</C>&apos;s reference, and each call says how
          it settles on failure.
        </p>
        <ul>
          <li>
            A failure rejects with what failed, or resolves to undefined with a
            report in <C>engine.errors</C> where the call says so, as a pick
            does.
          </li>
          <li>
            A cancellation or a teardown (the engine, or the view, world,
            tileset or clamp the call waits on, destroyed or removed first)
            rejects with an <C>AbortError</C>, with no exception: a pick, a ray
            cast and a clamp&apos;s <C>whenSettled</C> included. A pick that
            simply finds nothing still resolves to undefined.
          </li>
          <li>
            A lost device fails what it held, <C>Engine.create</C> included. A
            content worker that fails, or gives no answer for 30 s, is ended,
            and the jobs it held reject.
          </li>
          <li>
            A load whose request is in flight when the engine is destroyed
            settles by the request&apos;s own limits: no first byte (the default
            policy rearms that timer, from 15 s up to 60 s, while the origin
            answers other requests; CS-146 sets limits per origin), no further
            byte in 10 s, or 180 s in all.
          </li>
        </ul>
        <p>
          The engine holds what waits on it in one kind of registry of pending
          operations, which its teardown settles. Tests inject each fault (a
          worker that fails to start or dies mid-request, a readback that
          throws, a lost device, a teardown during a load) and check that every
          call settles within a stated bound.
        </p>
        <Written
          from={
            <>
              <C>packages/core/src/scene/Engine.ts</C>,{" "}
              <C>packages/core/src/scene/pendingOperations.ts</C> and{" "}
              <C>test/settles.test.ts</C>
            </>
          }
          on="2026-12-04"
        />
      </Section>

      <Section title="The GPU entry">
        <p>
          The GPU layer is in <C>cesium/gpu</C>: <C>GpuDevice</C>, the{" "}
          <C>Capabilities</C> it reports, its <C>LimitsTier</C>, and{" "}
          <C>gpuOf(engine)</C>, which returns an engine's device. It is for
          hosts that share a device, tools and tests, and it runs on the main
          thread only, because a device can't cross threads. The main entry,{" "}
          <C>cesium</C>, exports none of these, and its declarations name none
          of them, with one exception: <C>World</C>'s constructor takes the
          engine's render context, which leaves the main entry with the rest of
          the world's GPU internals (CS-107). The <C>limits</C> engine option
          takes a <C>LimitsOption</C> from the main entry. An application that
          only draws needs nothing from the GPU entry: the engine opens its own
          device, and <C>view.support</C> says what that device can do.
        </p>
        <Written
          from={
            <>
              <C>packages/core/src/gpu.ts</C>,{" "}
              <C>packages/core/src/scene/Engine.ts</C> and{" "}
              <C>packages/cesium/package.json</C>
            </>
          }
          on="2026-11-25"
        />
      </Section>

      <Section title="The optional subsystems' entries">
        <p>
          The main entry, <C>cesium</C>, loads only what a view needs to draw.
          Five subsystems a page may never use have entries of their own, so a
          page that doesn't import them doesn't load them: <C>cesium/brep</C>{" "}
          (the render form, the builder and validator, tessellation and
          sectioning), <C>cesium/caps</C> (the caps that close a clip),{" "}
          <C>cesium/georeference</C> (height offsets, vertical exaggeration and
          the map projections as transform nodes), <C>cesium/transforms</C> (the
          function maps: bend, twist, lattice and the rest) and{" "}
          <C>cesium/geometry</C> (geometry queries per object). A name imported
          from the main entry before this change, such as <C>webMercator</C> or{" "}
          <C>BrepBuilder</C>, now comes from its entry. The names are the same.
          A dev server serves each module of an import as its own request, so
          the split takes about a tenth of the core entry's modules off a page
          that uses none of them. The world's own b-rep draw path, what{" "}
          <C>World.addBrep</C> runs, sits behind a seam (CS-1709): the main
          entry loads none of it, and it loads with whatever gives a page a
          form, such as <C>cesium/brep</C> or <C>cesium/caps</C>. That takes 14
          modules off a page with no b-rep. <C>World.addBrep</C> stays
          synchronous, and says what to import if it is called before the draw
          path has loaded.
        </p>
        <Written
          from={
            <>
              <C>packages/core/package.json</C>,{" "}
              <C>packages/core/src/scene/world/brepSeam.ts</C>,{" "}
              <C>test/coreEntryModules.test.ts</C> and <C>api/surface.txt</C>
            </>
          }
          on="2026-12-04"
        />
      </Section>

      <Section title="Terrain regions">
        <p>
          A globe's terrain is drawn at an opacity in a region or everywhere,
          through <C>globe.terrain</C>. Only what <C>Engine.addTerrain</C> and{" "}
          <C>addEllipsoid</C> return has it: on another tileset it is a compile
          error. The Rendering tab shows how it draws.
        </p>
        <CodeBlock language="ts" code={snippetText("terrain.next.ts")} />
        <ul>
          <li>
            <C>globe.terrain.addRegion(shape, options)</C> returns a region.
            Opacity runs from 0, a cut, to 1, no effect, and a set never
            recompiles.
          </li>
          <li>
            <C>ground</C> says whether heights and rays still treat it as
            ground. It defaults to true, unless the region is added at opacity
            0, and an opacity change never alters it.
          </li>
          <li>
            <C>"everywhere"</C> takes the whole globe, and holds one of the 32
            region slots while its opacity is below 1. Where regions overlap,
            the least opacity wins.
          </li>
          <li>
            <C>pickThrough</C> decides whether picks stop at the ground or go on
            to what shows through it. It defaults to false, and it can be set on
            the region at any time.
          </li>
        </ul>
        <p>
          <C>opacity</C>, <C>ground</C> and <C>pickThrough</C> are properties of
          the region, and <C>remove()</C> ends it. Height captures follow{" "}
          <C>ground</C> too, whatever the opacity.
        </p>
        <Written
          from={<C>packages/core/src/globe/Globe.ts</C>}
          on="2026-11-08"
        />
      </Section>

      <Section title="Placing and deforming content">
        <p>
          Where content sits in a tree of frames decides how it is drawn. A
          curvilinear frame is a node over the content it deforms: vertical
          exaggeration, a projection, a bend, a lens. The built-ins come from
          the core (<C>verticalExaggeration</C>, <C>utm</C>, <C>bend</C> and the
          rest), <C>curvilinearFrame</C> and <C>switchFrame</C> in{" "}
          <C>cesium/frames</C> put them in the tree, and your own is a
          restricted-JavaScript function the engine parses, never evaluates. The{" "}
          <a href={docsHref("transform-graph")}>Transform graph tab</a> explains
          it.
        </p>
        <CodeBlock language="ts" code={snippetText("exaggeration.next.ts")} />
        <ul>
          <li>
            <C>pickIn</C> reads a pick, and <C>pointIn</C> and <C>measureIn</C>{" "}
            a point or a distance, in any node, in float64. <C>accuracyAlong</C>{" "}
            gives the accuracy along a route, from the Jacobian of each
            curvilinear node and its own stated figure.
          </li>
          <li>
            A slider is a <C>PlacementParameter</C>, one float. A view can hold
            its own value with <C>view.setParameter</C>, and a switch node takes
            a different route in each view.
          </li>
          <li>
            <C>Georeference</C> replaces <C>DesignPlacement</C>. Placement modes
            are decided against, and the <C>mode</C> field goes with the API
            review.
          </li>
        </ul>
        <Written
          from={
            <>
              <C>packages/core/src/transform</C>,{" "}
              <C>packages/core/src/transforms</C>,{" "}
              <C>packages/core/src/georeference</C>,{" "}
              <C>packages/frames/src/curvilinearFrame.ts</C> and the design note
              docs/design/transform-graph.md
            </>
          }
          on="2026-11-12"
        />
      </Section>

      <Section title="The principles behind it">
        <ul>
          {PRINCIPLES.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <Written
          from="the overall plan, sections 3.10 and 13.37"
          on="2026-11-12"
        />
      </Section>

      <Section title="The surface, by entry point">
        <p>
          For how this differs from 1.x, the 1.x to 2.0 API tab goes area by
          area, with breaking changes first.
        </p>
        <DataTable
          label="Exports per entry point"
          columns={[
            { head: "Entry point", cell: (r) => <C>{ENTRY_PATH[r.entry]}</C> },
            ...KINDS.map((kind) => ({
              head: kind,
              numeric: true,
              cell: (r: (typeof data.surface.entries)[number]) =>
                r.kinds[kind] ?? 0,
            })),
            { head: "Total", numeric: true, cell: (r) => r.total },
          ]}
          rows={data.surface.entries}
        />
        <Generated from={<C>api/surface.txt</C>} />
        <p>
          Stability tiers are the map's fourth column, and {count(untiered)} of{" "}
          {count(data.surface.total)} names have none yet. The public API review
          (CS-102) assigns them and proposes moves. Until then, treat every name
          here as subject to change.
        </p>
        <Tabs.Provider selectedId={selected} setSelectedId={setSelected}>
          <Tabs.TabList aria-label="Entry points">
            {data.surface.entries.map((e) => (
              <Tabs.Tab id={`entry-${e.entry}`} key={e.entry}>
                {ENTRY_LABEL[e.entry] ?? e.entry}
              </Tabs.Tab>
            ))}
          </Tabs.TabList>
          {data.surface.entries.map((e) => (
            <Tabs.TabPanel tabId={`entry-${e.entry}`} key={e.entry}>
              {selected === `entry-${e.entry}` ? (
                <NameList entry={e.entry} />
              ) : null}
            </Tabs.TabPanel>
          ))}
        </Tabs.Provider>
      </Section>

      <Section title="What the examples needed from the API">
        <p>
          Examples are meant to use only the public API, and where one has to
          reach past it, the reach is recorded. Two lists come out of that. Each
          entry says what is there today, the proposed move and what the move
          would break among the examples and the bench.
        </p>
        <ul>
          <li>
            <strong>Promote</strong>, what the examples built that every app
            will need: composing accuracy across reference frames, the
            reference-frame tree, placing labels over the view, camera
            hand-overs, stale answers to async work, the B-rep kernel client,
            and three small helpers.
          </li>
          <li>
            <strong>Demote</strong>, what is exported only because an example
            reaches into it, or exposes internals. Most of the candidates are
            already out of the entry points, or are better kept: the terrain ray
            cast and the level-zero error are gone, and test-only members are
            stripped from the published types.
          </li>
        </ul>
        <p>
          Nothing has moved yet. The public API review decides each entry, along
          with the names it leaves open: the transform graph's route names,
          where <C>GpuDevice</C> and <C>World</C> sit, and what to call the main
          entry point.
        </p>
        <Written
          from={
            <>
              <C>api/surface.txt</C> and what the examples and the bench import
            </>
          }
          on="2026-11-25"
        />
      </Section>

      <Section title="The API's shape, checked">
        <p>
          A second check read every public signature for shape, the way users
          meet it in three.js, Babylon.js and MapLibre: how asynchronous work is
          waited for and canceled, how things end, how a page hears about
          changes, whether units and reference frames are stated, and whether
          errors say what to do. What it found:
        </p>
        <ul>
          <li>
            <strong>Canceling</strong> is already the web platform&apos;s shape
            (a <C>signal</C> option, as <C>fetch</C> takes) on 36 of the 88
            calls that return a promise. Tileset, terrain and ion loads and
            picks don&apos;t take the caller&apos;s own signal yet.
          </li>
          <li>
            <strong>Ending things</strong> uses six verbs today. One word,{" "}
            <C>dispose()</C> with <C>Symbol.dispose</C>, is already chosen.
          </li>
          <li>
            <strong>Listening</strong> has five shapes: an <C>events</C>{" "}
            emitter, <C>onX</C> and <C>watch</C> methods, single-listener
            properties and standing queries. The proposal is one emitter whose
            listeners can end with a signal.
          </li>
          <li>
            <strong>Units</strong> are in the documentation, never in a type, as
            in the three libraries. Angles are radians in most of the core and
            degrees in about ten places, which the proposal names in those
            places.
          </li>
          <li>
            <strong>No WebGPU type in the main entry</strong>: 34 members still
            name one, most of them the renderer&apos;s internals on <C>World</C>
            . The proposal moves them out and adds a test that holds the line.
          </li>
        </ul>
        <p>
          Nothing has moved yet. The public API review decides each point with
          the owner.
        </p>
        <Written
          from={
            <>
              <C>api/surface.txt</C>, the signatures behind it, and the three
              libraries&apos; sources
            </>
          }
          on="2026-12-05"
        />
      </Section>

      <Section title="Still to write">
        <ul>
          <li>
            Hand-written summaries of the main classes in each entry point.
          </li>
          <li>
            Links from each name to its documentation, once generated reference
            docs exist.
          </li>
        </ul>
      </Section>
    </Page>
  );
}
