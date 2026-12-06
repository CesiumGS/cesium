import { CameraTick } from "../flows.tsx";
import { C, Figure, Page, Section, Written } from "../parts.tsx";
import { docsHref } from "../nav.ts";

const LAYERS = [
  {
    name: "Application or host",
    owns: 'Which rig and controller, presets, what "zoom to fit" fits, tours, what content it declares. It may bring its own resolver',
    blind: "Render space",
  },
  {
    name: "Viewer",
    owns: "Defaults: a rig on ITRF, globe controls, the default gestures, an ellipsoid-only Earth",
    blind: "Nothing: it's a convenience on top",
  },
  {
    name: "Frames module (optional)",
    owns: "The resolver over the frame tree; binding anchors to reference frames; per-vertex placements for a given render root",
    blind: "Cameras, controllers",
  },
  {
    name: "Frame resolver (an interface)",
    owns: "Where is reference frame A in reference frame B at this scene time, and how fast is it moving?",
    blind: "Who asks",
    accent: true,
  },
  {
    name: "Animation core",
    owns: "Values over a timeline, easing, playback, a wall-clock or scene-clock choice per animation",
    blind: "Cameras, reference frames, Instant",
  },
  {
    name: "Camera layer",
    owns: "Rigs, controllers and their constraints, gesture bindings, transitions. Each tick it decides each view's render root",
    blind: "Which library answers its questions about reference frames",
  },
  {
    name: "Scene core",
    owns: "Render space; the camera's pose and projection in it; the transform table; anchors; each draw's placement",
    blind: "What render space means",
  },
  {
    name: "GPU renderer",
    owns: "Camera-relative shaders: an eye position (hi/lo) and a rotation per anchor",
    blind: "Reference frames, rigs, time",
  },
];

export function Cameras() {
  return (
    <Page
      tab="cameras"
      title="Cameras"
      lede={
        <>
          A camera rig is only a pose in a reference frame. The rig's reference
          frame decides what holds still: on <C>MOON_ME</C> the Moon stays put,
          on <C>GCRF</C> the Earth turns underneath, and on a trajectory the
          camera rides along. Each layer of the chain owns one thing and reaches
          the next through an interface.
        </>
      }
    >
      <Section title="The layers of the camera chain">
        <div
          className="stack"
          role="table"
          aria-label="Layers of the camera chain"
        >
          <div className="stack-row stack-head" role="row">
            <div role="columnheader">Layer</div>
            <div role="columnheader">Owns</div>
            <div role="columnheader">Knows nothing about</div>
          </div>
          {LAYERS.map((l) => (
            <div
              className={l.accent ? "stack-row accent" : "stack-row"}
              role="row"
              key={l.name}
            >
              <div className="stack-name" role="cell">
                {l.name}
              </div>
              <div role="cell">{l.owns}</div>
              <div role="cell">{l.blind}</div>
            </div>
          ))}
        </div>
        <p>
          The highlighted interface is why the frames module is optional.
          Without it, the resolver is the core's own transform table: its nodes
          and anchors are the only reference frames, and a rig can still follow
          a moving node. A host can also bring its own resolver.
        </p>
      </Section>

      <Section title="Which layer knows what, checked against the code">
        <p>
          <C>test/layerKnowledge.test.ts</C> reads each layer's sources and
          fails, naming the layer and the name that leaked, when a layer names
          what its row says it knows nothing about. Today:
        </p>
        <ul>
          <li>
            The GPU renderer names no reference frame, rig or time in its
            imports and signatures. It did import the resolver's error type,
            only to print a message; that import is gone. One use remains in a
            body, which the test can't see: it reads a clip set's reference
            frame name to word an error, and the review lists it.
          </li>
          <li>
            The camera layer imports neither the frames library nor the time
            library, and the animation core's one file today (the scene clock
            interface) names no <C>Instant</C>. The animation core itself is not
            built yet.
          </li>
          <li>
            The application (the examples, the demo and the standalone pages)
            names no render root.
          </li>
          <li>
            The scene core still names reference frames: the world holds the
            frame resolver, and the transform table hands out nodes as reference
            frames. The frames module still knows three things of the other
            side: a view, an engine and the rig type. Each is listed in the test
            with the move that would mend it, for the public API review.
          </li>
        </ul>
        <Written
          from="test/layerKnowledge.test.ts and the plan 5 spec, sections 7.2 and 15.2"
          on="2026-11-25"
        />
      </Section>

      <Section title="What happens each tick, per view">
        <Figure caption="One tick, from what an application does to what the GPU reads. The precision of the values crossing to the GPU is on the Precision and accuracy tab.">
          <CameraTick />
        </Figure>
        <p>
          <strong>The rule:</strong> a view's render space is its rig's position
          reference frame, or the blend reference frame while a transition runs.
        </p>
      </Section>

      <Section title="What re-rooting changes">
        <p>
          Re-rooting never changes pixels for content placed rigidly. Below the
          application, though, the root is real:
        </p>
        <ul>
          <li>
            Per-vertex placements depend on it, which is why straight design
            lines draw straight in a design view.
          </li>
          <li>Picks come back in it.</li>
          <li>The sky gets the camera's position per body through it.</li>
          <li>
            Anything that compares across ticks works per anchor. With a rig on
            GCRF the whole Earth moves in render space while the clock runs, so
            nothing may assume content standing still in its anchor stands still
            in render space.
          </li>
        </ul>
      </Section>

      <Section title="Rigs and anchors">
        <p>
          A rig splits position from orientation. Position is an anchor, an
          offset and the reference frame the offset is expressed in. Orientation
          is a reference frame whose axes the camera follows, or an aim at a
          target. A rig holds no rules about where the camera may go:
          controllers own the constraints.
        </p>
        <p>
          An anchor is a top-level transform whose placement is set per view,
          each tick. Bodies, engineering frames and trajectories each get one.
          The core places the camera in each anchor rather than each anchor in
          render space: draws keep anchor-relative transforms, uploaded once,
          and the vertex stage subtracts a per-anchor eye position. That is the
          same camera-relative scheme as before, with one eye per anchor instead
          of one per view.
        </p>
        <Written
          from="the plan 5 spec, sections 7.2, 7.4 and 7.5"
          on="2026-11-08"
        />
      </Section>

      <Section title="Under an exaggeration the camera stays still">
        <p>
          A curvilinear frame, a curvilinear edge of the{" "}
          <a href={docsHref("transform-graph")}>transform graph</a>, bends what
          sits under it, not the camera's frame. Vertical exaggeration puts the
          camera at ITRF and the curvilinear frame over the content's node, so
          the camera doesn't move when a slider does, and terrain, tilesets and
          pins rise toward it. Placing the curvilinear frame between ITRF and
          the camera instead would bend the camera's own frame and move it.
          Where an application wants the camera inside a curvilinear space, it
          sits at a node under the curvilinear frame.
        </p>
        <p>
          A lens on the camera branch (distortion applied after the view) is a
          scene in the transform graph gallery, with known gaps: streaming
          tilesets through it draw nothing, because selection works through a
          map with z ≤ 0; moving the camera re-derives every draw's route, which
          is slow enough to see; and routes through a curvilinear step's inverse
          don't compile. The general fix, an "eye step" evaluated in the vertex
          stage from uniforms, is follow-up task 11 in the transform graph plan.
        </p>
        <Written
          from="the design note docs/design/transform-graph.md, and the transform graph plan's task 11"
          on="2026-11-12"
        />
        <p className="provenance">
          The lens gaps above are from 2026-11-12. The inverse one still holds
          on 2026-11-23: the compiler refuses such a step, in{" "}
          <C>packages/core/src/transform/compile.ts</C>. The cost of re-deriving
          routes was timed in 2026-11-12 trials, with no run ID, so this page
          gives no figure for it.
        </p>
      </Section>

      <Section title="What's still being built">
        <p>
          Plan 5a (render space, anchors and the camera chain) and plan 5b
          (two-vector reference frames and the rig presets, <C>rigPreset</C>,
          with <C>CameraLayer.held</C> saying why a rig holds) are built; the
          public API review may still change their names. Controllers beyond the
          globe's, gesture bindings, transitions between live rigs and the
          animation core come in sub-plan 5d, which was rewritten against the
          transform graph.
        </p>
        <p>
          The orthographic camera is built (CS-218).{" "}
          <C>Camera.setOrthographic</C> gives an orthographic projection by its
          height, as wide as each view's aspect makes it, the way the field of
          view fits any view. What the engine derives from the camera's
          projection matrix for any matrix (CS-1117) works for it: rays, depth,
          culling planes, picks, and level of detail, where a tile's
          screen-space error is the same at every distance and 3D Tiles' fog
          term is off. Not everything does yet. The sky draws one flat color.
          The controllers turn a pixel into an angle with the field of view, so
          their pan and tilt do nothing, and the wheel moves the camera rather
          than changing the height. A measurement's curve sampling,{" "}
          <C>ScreenScale</C> in <C>@cesium/measure</C>, takes a field of view,
          and refuses an orthographic view's 0 by name: give it a tolerance in
          meters there. Fitting a camera to a sphere or a box, and a dolly that
          narrows a perspective view into an orthographic one while a focus
          plane keeps its scale, are written but not public: they go in a
          navigation package with the controllers (CS-1124). Sections, plan and
          profile views and printing to scale build on this camera.
        </p>
        <Written
          from="the orthographic camera's tests, test/orthographic.test.ts, test/fitBounds.test.ts and test/transitionDolly.test.ts"
          on="2026-12-05"
        />
        <p>
          A camera record also carries intrinsics, an off-center principal point
          and a named distortion model (<C>CameraIntrinsics</C>,{" "}
          <C>CameraDistortion</C>, CS-814), for sensor pipelines that describe a
          camera that way.
        </p>
      </Section>
    </Page>
  );
}
