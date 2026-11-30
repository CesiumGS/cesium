import { VectorFlow } from "../flows.tsx";
import { C, Figure, Page, Section, Written } from "../parts.tsx";

export function Vector() {
  return (
    <Page
      tab="vector"
      title="Vector rendering"
      lede={
        <>
          So far this means live points: tracks, vehicles and symbols, styled
          and clamped on the GPU. A point isn't a JavaScript object on the hot
          path, which is what lets the count reach millions. Lines, polygons,
          labels and vector tiles are designed to draw on the same path, and
          aren't built yet.
        </>
      }
    >
      <Section title="How a point gets drawn">
        <Figure caption="A style's pipelines are made when it compiles. The rest runs each tick, with no per-point JavaScript.">
          <VectorFlow />
        </Figure>
      </Section>

      <Section title="Measured, in words">
        <p>
          In Dyno&apos;s full viewer, with terrain, imagery, atmosphere, shadows
          and ambient occlusion, at a 20 km overview, on an NVIDIA RTX laptop
          GPU: 100,000 and 1,000,000 moving points held the display rate, with
          the main thread spending little time on each tick, and 10,000,000 did
          not. Ten million points are bound by their 60 million vertex
          invocations per tick. Feeding new positions in slices at 10 Hz cost
          the main thread little at each count.
        </p>
        <p>
          The figures are in <C>docs/history/real-time-tracks-milestone.md</C>.
          They have no run ID in <C>bench/results</C> or Dyno&apos;s results
          store, and they predate plan 5a, so this page gives the outcome in
          words and not the numbers. The <C>tracks</C> suite checks correctness:
          a clamp on hills agreed with ray casts within its limit. That&apos;s
          agreement between two methods, not accuracy against surveyed ground.
        </p>
        <Written
          from="the overall plan, Real-time tracks and the design note docs/design/real-time-tracks.md"
          on="2026-11-08"
        />
      </Section>

      <Section title="Shared with B-reps">
        <p>
          Vector lines, fills and strokes share their kernels with B-rep edges,
          trimmed faces and CAD edge styles. The vector design sets those
          kernels, as vectors are their harder user. Two are already running for
          B-reps: <C>coverage.slang</C>, the per-pixel winding test over
          quadratic pieces in bands, which tests every trimmed face&apos;s (u,
          v) against its pcurves on the GPU, and the line pipeline that draws a
          solid&apos;s exact edges, pulled toward the camera in depth alone. A
          vector fill or stroke would reuse them, but none is built. The{" "}
          <a href="#/breps">B-reps tab</a> lists what's shared and the order the
          work goes in.
        </p>
        <Written
          from="the design note docs/design/breps-and-geometry-queries.md"
          on="2026-11-12"
        />
      </Section>

      <Section title="Lines, polygons and labels: the design">
        <p>
          One drawing path is designed for four kinds of mark: points, strokes,
          fills and glyphs. Vector sources (GeoJSON, MVT, feature services), CAD
          line and point styles, mesh and B-rep edges, and the engine&apos;s own
          overlay lines all draw on it, so a line looks and costs the same
          wherever it comes from. Each kind is culled on the GPU, styled by the
          same style stage, expanded from its stored points in the vertex stage,
          and antialiased by its coverage per pixel. Points and strokes are
          built. Both run on the shared interface: the same four stages and the
          same four bind groups (the view, the world&apos;s tables, the
          kind&apos;s lists, the style), with a test that counts each
          stage&apos;s storage buffers against the base tier&apos;s limit of
          eight. The cull of each uses all eight in its compute stage, so a new
          kind&apos;s lists must fit beside the world&apos;s tables, not add to
          them.
        </p>
        <p>
          A stroke set draws wide lines from their vertices on the GPU: widths
          in pixels or meters (under a pixel it draws a pixel wide, faded),
          miter, bevel and round joins, butt, square and round caps, and
          antialiased edges. A translucent stroke blends once per pixel, however
          many of its own pieces overlap: it draws into a layer that keeps the
          largest value per sample, and the layer goes over the scene once. Its
          geometry has a CPU twin that the tests check against the stroke&apos;s
          true shape, since the test device draws nothing; the pixels are
          checked in the Lab&apos;s <C>strokes</C> case. Two limits stand. The
          layer goes over the scene before the translucent surfaces and is not
          sorted with them. And a set is not yet in the public API, fed from
          feature rows, picked, or drawn on the overlay path.
        </p>
        <p>
          Polygon fills are triangulated, and not yet drawn. A function turns a
          polygon with holes into triangles on the ellipsoid, using the{" "}
          <C>earcut</C> library (ISC license) behind that one function, and runs
          as a worker job. A ring across the antimeridian is one continuous
          ring, and one around a pole is triangulated in the plane tangent at
          the pole. Edges are split before triangulating and triangles after, so
          a country-sized fill sags below the ellipsoid by no more than a stated
          chord tolerance, 100 meters by default; where neighboring triangles
          split differently, a gap no wider than that tolerance can open between
          them. Outlines become stroke lines that skip a tile&apos;s edges.
          Glyphs aren&apos;t built.
        </p>
        <ul>
          <li>
            The first step will draw wide lines with joins and caps (built),
            filled polygons with holes (triangulated), and points, from vector
            features, with picks that return the feature.
          </li>
          <li>
            Lines and fills draped on terrain wait for the surface projection
            below to be built. Until then, lines and fills with heights will
            draw at those heights. Ones meant for the terrain won&apos;t be
            drawn, and the engine will say why.
          </li>
          <li>
            Labels will be drawn here. Shaping their text, placing them and
            hiding the ones that collide belong to the styling runtime: a shared
            component, written in Rust and compiled to WebAssembly, that turns
            any styling language into work a viewer runs. Its first pieces,
            collision on the GPU each tick among them, are planned as part of
            the vector work, and labels wait for them.
          </li>
        </ul>
        <Written
          from="the design note docs/design/vector-drawing.md and its plan"
          on="2026-11-24"
        />
      </Section>

      <Section title="Draping, classification and decals: the design">
        <p>
          One design covers everything projected onto the surfaces it lies on:
          lines and fills draped on the ground, imagery on 3D Tiles and models,
          classification volumes, decals, and images projected from a point.
          Each projection is a region, the surfaces it targets, and what it does
          there, the same words clip sets use. Its targets are terrain,
          tilesets, models or named scene items, a superset of 1.x&apos;s{" "}
          <C>ClassificationType</C>, and a set can apply to what none of its
          regions covers, as 1.x&apos;s inverted classification does. None of it
          is built yet.
        </p>
        <ul>
          <li>
            Every tick, a compute pass sorts the projections into small tiles of
            the screen. A second works out, for each pixel, what the projections
            there add to the surface under it, from a first pass of the
            scene&apos;s depth (the one ambient occlusion uses, drawn for
            projections too when ambient occlusion is off). Each surface then
            reads its pixel&apos;s result and changes its color before lighting.
            So a draped road is lit, shadowed and hazed like the hill under it,
            and no stencil or extra volumes are needed. Lines and fills on
            terrain come first; on tilesets and models next, also before the
            first beta.
          </li>
          <li>
            Imagery on tilesets and models works as it does on terrain: a
            texture per tile, made from the imagery&apos;s own tiles at the
            detail that tile needs.
          </li>
          <li>
            Classification by any closed mesh counts how many of the mesh&apos;s
            faces lie behind each pixel, as section caps already do. An odd
            count is inside.
          </li>
          <li>
            1.x also classifies point clouds and translucent tilesets, and both
            are planned to take projections before the first beta. Gaussian
            splats come with point clouds where the same path fits. The design
            finds they won&apos;t be classified by closed meshes, because that
            count needs the first depth pass, which blended splats don&apos;t
            draw into; translucent surfaces meet the same limit, and their
            measured design will say how they handle it.
          </li>
        </ul>
        <p>
          The way was chosen by measuring four on one GPU, an Apple M2, with a
          synthetic city of streets and blocks on hills: the one above, the same
          work in every surface&apos;s own shader, 1.x&apos;s volumes without a
          stencil, and textures per terrain tile. Doing the work in each
          surface&apos;s own shader cost five to twenty-two times as much.
          Volumes cost about half as much from high up, about the same at a
          slant, and two and a half to three and a half times as much at street
          level, and they blend over light already computed. Textures were
          cheapest per tick, but rebuilding them for one street-level view took
          about two ticks&apos; time at 60 per second, and they fix a
          line&apos;s width in pixels per tile. Other GPUs aren&apos;t measured
          yet. A run on an NVIDIA GPU comes before building it, and could reopen
          the choice if doing the work in each surface&apos;s own shader comes
          within twice the cost there.
        </p>
        <Written
          from="the design note docs/design/surface-projection.md, its plan, and the spike spikes/surfaceProjection.ts"
          on="2026-11-25"
        />
      </Section>

      <Section title="Still to write">
        <ul>
          <li>The style language, and how it relates to 3D Tiles styling.</li>
          <li>A comparison against 1.x entities and billboard collections.</li>
        </ul>
      </Section>
    </Page>
  );
}
