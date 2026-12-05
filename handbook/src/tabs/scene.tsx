import { useId } from "react";
import {
  C,
  Cite,
  CodeBlock,
  DataTable,
  Figure,
  Page,
  Section,
  Sources,
  Written,
} from "../parts.tsx";
import { snippetText } from "../snippets.ts";
import { docsHref } from "../nav.ts";
import { Sec, useSectionLinks } from "../anchors.tsx";

const OWNS = [
  {
    what: "Engine",
    owns: "The GPU device, pipelines, the request scheduler, the workers and the loop. It lists every view and tileset.",
    relation: "It makes worlds and views.",
  },
  {
    what: "World",
    owns: "The geometry arena, material table, texture sets, draw records, transform table, anchors and items.",
    relation: "Any number per engine. Content in one isn't in another.",
  },
  {
    what: "View",
    owns: "A camera, a target, its observer (exposure, tone mapping, glare and post stages) and lighting, and where each anchor sits in its render space.",
    relation:
      "Any number per engine. Each shows one world, and worlds can have several.",
  },
  {
    what: "Tileset",
    owns: "Content: the tile tree, its selection and cache, loaded tiles' geometry and transforms, its attributions, and a second position if the content has one.",
    relation: "Belongs to one world, and hangs under one anchor.",
  },
  {
    what: "Scene item",
    owns: "One drawing of a tileset: its placement, tint, opacity, view mask, show flag and shader, and a draw record and draw item per draw.",
    relation: "Any number per tileset, in a flat list on the world.",
  },
  {
    what: "Anchor",
    owns: "A top-level transform whose place in render space is set per view. It names a reference frame (a node of the transform graph).",
    relation:
      "Any number per world. Content under it keeps anchor-relative transforms.",
  },
  {
    what: "Reference frame",
    owns: "Where one frame is in another at a time, as a tree. Hierarchy lives here, and so does what's curvilinear: an edge may be curvilinear.",
    relation: "The core's resolver answers, or the optional frames module.",
  },
];

const SHARED = [
  {
    level: "One per engine",
    things: "The GPU device, pipelines, request windows per origin, the loop",
  },
  {
    level: "One per world",
    things:
      "The geometry arena, material and draw record tables, transforms, anchors",
  },
  {
    level: "One per tileset, whatever its items",
    things:
      "The tile tree, selection, cache, bounds, attributions, loaded geometry and transforms",
  },
  {
    level: "One per item",
    things:
      "Placement, tint, opacity, view mask, show, shader. Per draw: a draw record, a draw item, and a material where its look needs one",
  },
  {
    level: "One per view",
    things:
      "The camera, target and observer, a selection pass, the cull's results, where each anchor sits",
  },
];

const RULES: { rule: string; detail: string }[] = [
  {
    rule: "Selection decides, then the mask",
    detail:
      "A view draws an item's tile only where selection chose that tile for the view too. A view no item shows selects and fetches nothing.",
  },
  {
    rule: "A tileset with no items",
    detail:
      "It selects nothing and sleeps, and its tiles stay cached until eviction. loadTileset alone fetches no content and takes no ticks.",
  },
  {
    rule: "Bounds",
    detail:
      "A tile's bounds grow by the farthest its items can move a vertex, and each draw is culled by its own item's. A hidden item doesn't pad them.",
  },
  {
    rule: "Below opacity 1",
    detail:
      "Only the translucent passes draw the item. It writes no depth, casts no shadow, takes no ambient occlusion and isn't picked. At 0 it isn't drawn.",
  },
  {
    rule: "Placement",
    detail:
      "Where each vertex is drawn, from the tile's position at 0 to its second position at 1, written in the content by a CESIUM_dual_position declaration. Setting it writes 4 bytes. Without a second position, it can only be 0.",
  },
  {
    rule: "Picks and snaps",
    detail:
      "They report the item they hit. Content coordinates exist only at placement 0 or 1, since between them a point has none.",
  },
  {
    rule: "Ground and collision",
    detail:
      "On each tile, the first opaque item that draws it carries these, so removing an item doesn't drop content from height queries or clamping.",
  },
  {
    rule: "After removal",
    detail:
      "A setter on a removed item keeps its value and does nothing else. world.add makes a new one.",
  },
];

const MODEL = [
  {
    concept: "Content",
    is: "What a source opened: one selection, one cache, one set of feature IDs, one edit layer.",
    usd: "The asset a reference points to, composed",
  },
  {
    concept: "Item",
    is: "Content placed once in a world, with its own place, look and views.",
    usd: "A prim with a reference or payload to that asset",
  },
  {
    concept: "Part",
    is: "A node inside content, such as a glTF node, named by a path from its item.",
    usd: "A prim under the referenced prim, with the item's overrides",
  },
  {
    concept: "Group",
    is: "An item that holds items. Its place is theirs to hang from, and hiding it hides them.",
    usd: "A grouping prim (kind group or assembly)",
  },
  {
    concept: "Place",
    is: "An anchor that names a reference frame, then a chain of transforms.",
    usd: "Transform operations; USD has no reference frames",
  },
  {
    concept: "Record",
    is: "A row in the world's GPU tables: what the renderer actually reads.",
    usd: "None: a renderer's own tables, not scene description",
  },
];

/** What owns what, and what's shared, with one tileset drawn twice. */
function SceneMap() {
  const titleId = useId();
  return (
    <svg viewBox="0 0 940 640" role="img" aria-labelledby={titleId}>
      <title id={titleId}>
        An engine holds one world and two views. In the world, one tileset holds
        the tree, one selection, one cache and the loaded tiles. Two scene items
        in a flat list draw that tileset, each with its own placement and look.
        They become draw records, one per item per draw, sharing the tiles'
        meshes and transforms. The tileset hangs under an anchor. Each view
        shows the world and sets where the anchor sits in its render space.
        Below the engine, a reference frame tree holds the hierarchy and answers
        where the anchor is.
      </title>

      <rect className="d-box" x={10} y={10} width={920} height={500} rx={8} />
      <text className="d-title" x={28} y={36}>
        Engine
      </text>
      <text className="d-text" x={96} y={36}>
        One GPU device, pipelines, the request scheduler, workers and the loop
      </text>

      <rect
        className="d-box-accent"
        x={28}
        y={52}
        width={610}
        height={444}
        rx={6}
        fillOpacity={0.25}
      />
      <text className="d-title" x={44} y={76}>
        World
      </text>
      <text className="d-text" x={100} y={76}>
        Geometry arena, materials, transforms
      </text>

      <rect className="d-box" x={44} y={92} width={262} height={204} rx={6} />
      <text className="d-title" x={58} y={116}>
        Tileset: the content
      </text>
      {[
        "The tile tree",
        "One selection, a pass per view",
        "One cache",
        "Bounds, from the farthest item",
        "Loaded tiles' meshes, transforms",
        "Its attributions",
        "A second position, if it has one",
      ].map((line, i) => (
        <text className="d-text" x={58} y={142 + i * 22} key={line}>
          {line}
        </text>
      ))}

      <text className="d-title" x={352} y={106}>
        world.items: a flat list
      </text>
      {[
        { y: 116, name: "Item 1", a: "placement 0, opaque", b: "all views" },
        {
          y: 208,
          name: "Item 2",
          a: "placement 1, opacity 0.4",
          b: "one view",
        },
      ].map((item) => (
        <g key={item.name}>
          <rect
            className="d-box"
            x={352}
            y={item.y}
            width={268}
            height={80}
            rx={6}
          />
          <text className="d-title" x={366} y={item.y + 24}>
            {item.name}
          </text>
          <text className="d-text" x={366} y={item.y + 46}>
            {item.a}
          </text>
          <text className="d-text" x={366} y={item.y + 66}>
            {item.b}
          </text>
          <path
            className="d-edge"
            strokeWidth={1.5}
            d={`M352 ${item.y + 40} H306 M316 ${item.y + 34} L306 ${item.y + 40} L316 ${item.y + 46}`}
          />
        </g>
      ))}
      <text className="d-text" x={329} y={186} textAnchor="middle">
        draws
      </text>

      <rect className="d-box" x={44} y={312} width={576} height={72} rx={6} />
      <text className="d-title" x={58} y={336}>
        Draw records, one per item per draw
      </text>
      <text className="d-text" x={58} y={358}>
        Each has its own tint, opacity, view mask and placement.
      </text>
      <text className="d-text" x={58} y={376}>
        The mesh and transform are shared. Nothing walks a tree per tick.
      </text>

      <rect className="d-box" x={44} y={400} width={576} height={80} rx={6} />
      <text className="d-title" x={58} y={424}>
        Anchor
      </text>
      <text className="d-text" x={58} y={446}>
        A top-level transform that names a reference frame.
      </text>
      <text className="d-text" x={58} y={466}>
        The tileset hangs under it, by default the Earth's.
      </text>

      {[
        { y: 52, name: "View 1" },
        { y: 280, name: "View 2" },
      ].map((view) => (
        <g key={view.name}>
          <rect
            className="d-box"
            x={682}
            y={view.y}
            width={232}
            height={200}
            rx={6}
          />
          <text className="d-title" x={696} y={view.y + 26}>
            {view.name}
          </text>
          {[
            "A camera and a target",
            "Observer and lighting",
            "A selection pass",
            "The cull's results",
            "Where each anchor sits",
            "in its render space",
          ].map((line, i) => (
            <text
              className="d-text"
              x={696}
              y={view.y + 52 + i * 22}
              key={line}
            >
              {line}
            </text>
          ))}
          <path
            className="d-edge"
            strokeWidth={1.5}
            d={`M682 ${view.y + 100} H638 M648 ${view.y + 94} L638 ${view.y + 100} L648 ${view.y + 106}`}
          />
          <text className="d-text" x={660} y={view.y + 90} textAnchor="middle">
            shows
          </text>
        </g>
      ))}

      <rect
        className="d-box-plain"
        x={28}
        y={534}
        width={884}
        height={92}
        rx={6}
        strokeWidth={1.5}
      />
      <text className="d-title" x={44} y={560}>
        Reference frame tree
      </text>
      <text className="d-text" x={44} y={584}>
        The hierarchy is here: ICRF, ITRF, a site's engineering frame and more.
      </text>
      <text className="d-text" x={44} y={606}>
        The core's resolver answers, or the optional frames module.
      </text>
      <path
        className="d-edge"
        strokeWidth={1.5}
        d="M560 534 V480 M554 490 L560 480 L566 490"
      />
      <text className="d-text" x={572} y={522}>
        where the anchor is, at this time
      </text>
    </svg>
  );
}

/** The sections another tab links to (`scene/<id>`). */
const LINKED = ["placement-graph"] as const;

export function Scene() {
  useSectionLinks("scene", LINKED);
  return (
    <Page
      tab="scene"
      title="Scene representation"
      lede={
        <>
          An engine holds worlds and views. A tileset is content, and a scene
          item is that content drawn once in a world, as often as asked. Items
          are a flat list, and hierarchy stays with the reference frame tree.
        </>
      }
    >
      <Section title="What owns what">
        <Figure
          scroll
          label="The engine, a world, a tileset with two items, and two views"
          caption="One tileset drawn by two items and shown in two views. One device, one selection and one cache serve all of it. Worlds, tilesets and views can each be several."
        >
          <SceneMap />
        </Figure>
        <DataTable
          label="What each owns, and how they relate"
          columns={[
            { head: "Object", cell: (r) => r.what },
            { head: "What it owns", cell: (r) => r.owns },
            { head: "How it relates", cell: (r) => r.relation },
          ]}
          rows={OWNS}
        />
        <Written
          from={
            <>
              <C>packages/core/src/scene/Engine.ts</C>,{" "}
              <C>packages/core/src/scene/World.ts</C>,{" "}
              <C>packages/core/src/scene/world</C>,{" "}
              <C>packages/core/src/scene/View.ts</C>,{" "}
              <C>packages/core/src/scene/SceneItem.ts</C> and{" "}
              <C>packages/core/src/streaming/Tileset3D.ts</C>
            </>
          }
          on="2026-11-09"
        />
      </Section>

      <Section title="Loading, then adding">
        <p>
          <C>engine.loadTileset</C> gives the content, and <C>world.add</C> puts
          it in a world. <C>engine.addTileset</C> does both, with one item at{" "}
          <C>tileset.items[0]</C>. The engine gives items no meaning: an
          application decides what each stands for.
        </p>
        <CodeBlock language="ts" code={snippetText("scene.next.ts")} />
        <p className="provenance">
          This compiles against the real types as part of a test.
        </p>
      </Section>

      <Section title="What's shared, and what isn't">
        <DataTable
          label="What's shared at each level"
          columns={[
            { head: "Level", cell: (r) => r.level },
            { head: "What", cell: (r) => r.things },
          ]}
          rows={SHARED}
        />
        <p>
          So a further item costs little: after the first, about 550 bytes a
          draw, by the code's reckoning, with nothing loaded twice. Tint and
          opacity write a draw record per loaded draw, so a color that changes
          every tick costs less as a custom shader's uniform.
        </p>
        <h3>How items behave</h3>
        <DataTable
          label="How scene items behave"
          columns={[
            { head: "Case", cell: (r) => r.rule },
            { head: "What happens", cell: (r) => r.detail },
          ]}
          rows={RULES}
        />
      </Section>

      <Section title="A flat list, not a scene graph">
        <p>
          GPU-driven drawing wants flat records: compute culls a table of draw
          records, and indirect draws consume the result. A tree walked per tick
          would add work the renderer has no use for, so nothing walks{" "}
          <C>world.items</C> per draw, and an item is a set of records once it's
          added.
        </p>
        <p>
          Hierarchy has a home already. An item hangs under its tileset's
          anchor, an anchor names a reference frame, and the frame tree answers
          where one frame is in another at a given time. So there's one tree,
          and the content's place in it decides how it's drawn: see the next
          section.
        </p>
      </Section>

      <Section title="Content placed in frames">
        <p>
          Where content sits in the{" "}
          <a href={docsHref("transform-graph")}>transform graph</a> decides what
          is curvilinear. A curvilinear frame over the Earth's content
          exaggerates the terrain and the tileset and leaves the Moon alone; the
          camera stays outside it. Content gets there by its anchor:
        </p>
        <ul>
          <li>
            <C>FramesResolver.bindAnchor(anchor, frame)</C> binds an anchor to a
            frame. Tiles under it are in that frame's own coordinates and are
            drawn through its route to the camera.
          </li>
          <li>
            <C>TilesetOptions.anchor</C> gives a tileset its anchor, fixed at
            load. Content with body-fixed (ECEF) meters, as most is, belongs in
            a frame whose coordinates are body-fixed, such as one under ITRF.
          </li>
          <li>
            <C>rootTransform: "none"</C> leaves out the root tile's{" "}
            <C>transform</C>, for a tileset authored in a projected CRS: its
            tiles stay in design coordinates, and the frame of that CRS is the
            projection.
          </li>
          <li>
            <C>GlobeOptions.frame</C> (and <C>Globe.frame</C>) does the same for
            terrain and imagery. The default is the body-fixed frame, and
            terrain keeps its exact height term under an exaggeration.
          </li>
          <li>
            <C>Georeference</C> is the core interface for where a tileset's
            design coordinates are drawn and the exact way back. The{" "}
            <a href={docsHref("georeferencing")}>Georeferencing</a> tab has it.
          </li>
        </ul>
      </Section>

      <Sec id="placement-graph" title="A host's placement graph">
        <p>
          A host application often has a placement graph of its own: sites, each
          holding several contents placed relative to it, sometimes with a small
          scale from geolocation. It maps onto the world's transform table, a
          tree of nodes in float64. Here a node is the table's root, an anchor,
          or a transform (<C>World.addTransform</C>), not a reference frame in
          the <a href={docsHref("transform-graph")}>transform graph</a>. Moving
          a node is one write, and everything under it follows. Draws, models
          and lights already hang under any node. The design in
          docs/design/placement-graph.md (CS-1518) extends that to every
          content, and adds answers in any node's coordinates.
        </p>
        <h3>How a host places its sites</h3>
        <ul>
          <li>
            <strong>Found each site on an anchor,</strong> placed in the body's
            fixed reference frame (<C>World.placeAnchor</C>, or a reference
            frame bound to it) with geolocation's rotation and translation. An
            anchor's place is rigid. A world holds 31 anchors, so a host on the
            Earth has 30 for its sites.
          </li>
          <li>
            <strong>Keep a rigid site node under the anchor</strong> for the
            site's own numbers. The host's camera numbers are there, and a rig
            roots there (<C>World.frameOf</C>) or at the anchor itself.
          </li>
          <li>
            <strong>
              Put geolocation's small scale on a node under the site node,
            </strong>{" "}
            and place each content under that scale node: directly, or under a
            node per content that moves within the site. Never root a rig at the
            scale node or below it. A reference frame must be rigid, so the
            camera layer refuses it and keeps the last good pose. Answers can
            still be asked in the scale node, in the contents' own units.
          </li>
          <li>
            <strong>Past 30 sites,</strong> or for sites that never move, hang
            the same pair of nodes per site under the body's anchor. It is as
            precise: every transform's origin is split against its anchor's eye
            before anything rotates, so sites far apart under one anchor draw
            with rounding of the same order (the{" "}
            <a href={docsHref("precision")}>Precision and accuracy</a> tab has
            the arithmetic).
          </li>
          <li>
            <strong>Give the views a rig, or place every anchor</strong> with{" "}
            <C>World.placeAnchor</C>: either way the camera layer places each
            view's anchors from the world's resolver. A host that places anchors
            per view itself (<C>View.setAnchorPlacement</C>) places none with{" "}
            <C>placeAnchor</C>, since the camera layer then replaces the host's
            placements.
          </li>
        </ul>
        <p>
          An anchor earns its slot by what a transform can't do: a place of its
          own per view (a site in its design space in one view and on the globe
          in another), a move that composes nothing below it, a reference frame
          of its own (bound to the catalog, or drawn through a curvilinear map
          its neighbors aren't), and reach: a view hides an anchor's draws when
          its eye is more than about 2.1 million km from the anchor.
        </p>
        <h3>Designed, not built yet</h3>
        <ul>
          <li>
            <strong>Tilesets under any node.</strong> A tileset hangs only under
            an anchor today (<C>TilesetOptions.anchor</C>, fixed at load). It
            will take a parent node, and its world, anchor and node will be
            readable at creation.
          </li>
          <li>
            <strong>Answers in any node's coordinates.</strong> Picks,{" "}
            <C>toPixel</C> and a content's bounds take a node, carried in
            float64, and a pick names the content and node it hit. Today{" "}
            <C>pickPosition</C> answers in the view's body anchor.
          </li>
          <li>
            <strong>A scale set at run time reaches selection,</strong> once
            tile selection runs in cesium-runtime: a content's placement crosses
            to it when it changes, and selection measures in the content's own
            coordinates. Today a tileset's geometric errors keep the scale its{" "}
            <C>modelMatrix</C> had at load.
          </li>
          <li>
            <strong>Body-fixed content under a site.</strong> Content can say
            its coordinates are body-fixed, and the engine keeps it where it is
            on its body, whatever node it hangs from, from where the views place
            its anchor. Today the host passes the site's inverse as a{" "}
            <C>modelMatrix</C> and rewrites it when the site moves.
          </li>
        </ul>
        <p>
          The names are working names until the public API review, and the
          defaults (where answers land without a node, and the body of content
          under a node with none) wait on the project's owner.
        </p>
      </Sec>

      <Section title="Beyond tilesets">
        <p>
          A world also draws content that isn't a tileset, through the same draw
          records and anchors. B-reps (<C>world.addBrep</C>) are tessellated on
          the GPU per view, and a b-rep with a blended material draws in the
          translucent passes. A CSG workspace (the CSG example) builds a tree of
          solids in a worker and draws the result as a b-rep.{" "}
          <C>engine.whenReady(view)</C> resolves once the view has rendered a
          frame in which no draw used a stand-in, so a page can hold its spinner
          until the first correct image. The{" "}
          <a href={docsHref("breps")}>B-reps</a> tab has the details.
        </p>
      </Section>

      <Section title="What's limited today">
        <ul>
          <li>
            <strong>One world.</strong> A tileset belongs to the first world
            it's added to. Adding it to another throws.
          </li>
          <li>
            <strong>Rigid normals on placed vertices.</strong> A vertex moved by
            a placement keeps its rigid normal: off by 0.197° on the 44 km
            corridor, and 0.225° calculated at 50 km.
          </li>
          <li>
            <strong>Instanced draws take no placement.</strong> A draw that
            can't take a second position, instanced or with no such attribute,
            is drawn at its own position by the item holding the tile's draws,
            and the tileset warns.
          </li>
          <li>
            <strong>Two kinds of item.</strong> A tileset's item takes a look
            (tint, opacity, a shader). An item of content from the
            content-source seam takes only show and its views.
          </li>
          <li>
            <strong>No place of its own.</strong> A tileset's anchor is set when
            it loads, so its items all sit in one place, and it hangs under an
            anchor, not under a transform node. Content's items do too.
          </li>
          <li>
            <strong>Models and the globe aren't items.</strong> A placed model (
            <C>model.place</C>) is a root transform with its draws.{" "}
            <C>world.add</C> refuses a globe's tileset.
          </li>
          <li>
            <strong>A placed model's parts are its own.</strong> Its glTF nodes
            are parts, named by path (<C>placement.parts()</C>,{" "}
            <C>placement.part("/body/Door")</C>), with a matrix, show, tint and
            opacity per part that this placement holds. Its glTF animations play
            per placement on the world's scene clock (
            <C>placement.animations</C>): play, pause, a rate and a time offset,
            so scrubbing the clock scrubs them and two placements animate apart.
            One that doesn't loop stops at its end, and a pose that can't change
            draws nothing more. Only node translation, rotation and scale play;
            skins and morph targets don't yet. A glTF file opened through the
            content-source seam has no parts yet, since its items share one
            place.
          </li>
        </ul>
        <Written
          from={
            <>
              <C>packages/core/src/scene/SceneItem.ts</C>,{" "}
              <C>packages/core/src/source/content.ts</C>,{" "}
              <C>packages/core/src/scene/gltfModel.ts</C>,{" "}
              <C>packages/core/src/scene/modelParts.ts</C> and{" "}
              <C>packages/core/src/streaming/Tileset3D.ts</C>
            </>
          }
          on="2026-12-05"
        />
      </Section>

      <Section title="The full model, designed">
        <p>
          The small version is what's built. The full version is designed in the
          note docs/design/scene-model.md, ahead of the public API review, so
          the review names the scene model once. The project's owner has
          answered the design's open questions, and the last part of this
          section lists the answers. It isn't built, apart from a placed model's
          parts and animations (above), and its names are working names until
          that review.
        </p>
        <DataTable
          label="The six concepts of the full scene model, and what each is in USD"
          columns={[
            { head: "Concept", cell: (r) => r.concept },
            { head: "What it is", cell: (r) => r.is },
            { head: "Closest in USD", cell: (r) => r.usd },
          ]}
          rows={MODEL}
        />
        <h3>What changes</h3>
        <ul>
          <li>
            <strong>One kind of item,</strong> for every kind of content, each
            with a place of its own. One tileset can then be drawn at two
            places, still loaded once.
          </li>
          <li>
            <strong>Models are content,</strong> and placing one makes an item.
            Its glTF nodes become parts, named by path, that an item can move,
            hide or tint, and its animations play per item on the scene's clock.
          </li>
          <li>
            <strong>An item's parent is a handle.</strong> An item hangs from an
            anchor, a transform or a group. Moving it to another parent is one
            operation that refuses a parent that would make a loop. If its
            parent ends, the item stays and falls back to the world's root.
            Groups are in the model (see the owner's answers below).
          </li>
          <li>
            <strong>A source's content can have content of its own.</strong> The
            content a source opens for it is contained by that content, asks for
            bytes through its parent's budget, and ends with it. The host's
            policy says which resolvers and origins a file's references may
            reach.
          </li>
          <li>
            <strong>The globe is content</strong> made of one terrain source and
            an ordered list of imagery layers, placed per body as an item. The
            layers' order, opacity and blending are the globe's, so every item
            of a globe shows the same layers.
          </li>
          <li>
            <strong>Geometry an application makes</strong> goes in as content of
            its own, so it gets items, stable IDs and edits like any other.
            Meshes and draws are records, not items.
          </li>
        </ul>
        <h3>How close to USD</h3>
        <p>
          It takes USD's concepts where the engine has the same thing:
          references (an item), payloads (content loaded by view), paths, and
          visibility that prunes a subtree, which USD's glossary calls "the
          simplest form of “pruning” invisibility" (
          <Cite id="usdGlossary" />
          ). It leaves composition to each source. A USD source composes its
          stage itself and hands the engine the result, so the engine has no
          layers and no opinions to resolve. The content's edit layer plays the
          part of a session layer, and an item's overrides on its parts play the
          part of local overrides on a referencing prim.
        </p>
        <h3>What the owner decided</h3>
        <p>
          The design asked four questions and proposed two changes to the
          lifetime rules. The project's owner answered them on 2026-11-29, each
          as the design recommended.
        </p>
        <ul>
          <li>
            <strong>Groups join the model.</strong> A group is a slot with a
            place, and hiding it hides what it holds. It is applied to flat
            records when it changes, so nothing walks the tree each tick, and
            the renderer stays flat.
          </li>
          <li>
            <strong>
              A source may open another kind of content as its child,
            </strong>{" "}
            as a USD stage that references a 3D Tiles tileset would need. The
            host's policy decides which resolvers and origins a file's
            references may reach, and the child gets none of its parent's
            credentials.
          </li>
          <li>
            <strong>Each content stays in one world.</strong> A second world
            opens the same named content again and shares only decoded data,
            through a counted, size-limited cache. Edits don't cross worlds.
          </li>
          <li>
            <strong>The engine doesn't save scenes yet.</strong> The host owns
            its scene document. The question comes back once a USD source can
            read a saved scene.
          </li>
          <li>
            <strong>Two lifetime rules change.</strong> An item the engine makes
            for a reference ends with its parent item, while an item whose
            host-set parent ends falls back to the world's root. A cache that
            keeps a result after its last waiter counts that keeping as one use.
          </li>
        </ul>
        <p>Follow-up work is filed for each of these, and none is built yet.</p>
        <h3>Related work being looked at</h3>
        <p>
          These are read as related work, and nothing here says how they'll
          relate to this engine or to each other.
        </p>
        <ul>
          <li>
            <strong>glTF 2.1,</strong> in the open at Khronos. Its tracking
            issue says the specification is under active development, with
            schema and normative text to follow. It lists a way for a glTF file
            to reference external glTF files, and per-node bounding volumes (
            <Cite id="gltf21" />
            ).
          </li>
          <li>
            <strong>OpenUSD.</strong> Its glossary calls a prim "the primary
            container object in USD", and a payload "a composition arc that is a
            special kind of a Reference" (<Cite id="usdGlossary" />
            ). The Alliance for OpenUSD promotes interoperability through it (
            <Cite id="aousd" />
            ).
          </li>
        </ul>
        <Written
          from="the design note docs/design/scene-model.md"
          on="2026-11-29"
        />
      </Section>

      <Sources ids={["gltf21", "usdGlossary", "aousd"]} />
    </Page>
  );
}
