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
          and antialiased by its coverage per pixel. Only points are built, and
          not yet on this shared path.
        </p>
        <ul>
          <li>
            The first step will draw wide lines with joins and caps, filled
            polygons with holes, and points, from vector features, with picks
            that return the feature.
          </li>
          <li>
            Lines and fills draped on terrain wait for the surface-projection
            design to choose how draping works. Until then, lines and fills with
            heights will draw at those heights. Ones meant for the terrain
            won&apos;t be drawn, and the engine will say why.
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

      <Section title="Still to write">
        <ul>
          <li>The style language, and how it relates to 3D Tiles styling.</li>
          <li>A comparison against 1.x entities and billboard collections.</li>
        </ul>
      </Section>
    </Page>
  );
}
