import { count, data, libraryEntry, size } from "../data.ts";
import { ShaderRoutes } from "../flows.tsx";
import {
  C,
  Cite,
  DataTable,
  Figure,
  Flow,
  Generated,
  Page,
  ProjectState,
  Section,
  Sources,
  Written,
} from "../parts.tsx";
import { docsHref } from "../nav.ts";

export function Shading() {
  const files = data.runtime.flatMap((g) => g.files);
  const compiler = files.find((f) => f.name === "slang-wasm.wasm");
  const compilerGlue = files.find((f) => f.name === "slang-wasm.js");
  const slangChunk = libraryEntry("core")?.lazy.find((c) => c.name === "slang");
  const slangWorker = data.bundles.library.assets.find(
    (a) => a.name === "slangWorker",
  );
  const routes = [
    {
      route: "WGSL, written directly",
      how: (
        <>
          The <C>wgsl</C> option of <C>CustomShader</C>
        </>
      ),
      cost: "Nothing extra to download. The shader is a string in your code.",
    },
    {
      route: "Slang, compiled at build time",
      how: (
        <>
          <C>scripts/slangShader.mjs</C> (<C>npm run slang</C>), with its output
          passed as <C>wgsl</C>. The recommended route.
        </>
      ),
      cost: "Nothing extra to download: it ships as WGSL. The cost is having slangc on the build machine.",
    },
    {
      route: "Slang, compiled at run time",
      how: <C>CustomShader.fromSlang</C>,
      cost: (
        <>
          The first compile downloads a chunk of {size(slangChunk?.kb)}, a
          worker of {size(slangWorker?.kb)}, {size(compilerGlue?.kb)} of glue
          and the compiler's WebAssembly: {size(compiler?.kb)}, or{" "}
          {size(compiler?.gzipKb)} gzipped. A shader compiled before comes from
          IndexedDB, and then the compiler doesn't load at all. Planned: the
          page loads the compiler itself, through an entry point of its own, and
          the engine validates what it produces.
        </>
      ),
    },
  ];
  return (
    <Page
      tab="shading"
      title="Shading and linker"
      lede={
        <>
          Slang is the one source of engine shaders, and WGSL is generated from
          it. User shaders join through a linker against a named boundary, so a
          mismatch is a diagnostic that names the unit and line, not a string
          that happened to concatenate. 3D Tiles styling joins the same way,
          without loading Slang at all.
        </>
      }
    >
      <Section title="Why one source">
        <p>
          The engine's shaders grew as hand-written WGSL: 26 files and about
          7,800 lines, with one file at 1,451. A Slang port made early on became
          a second copy nobody kept in sync, and it eventually rendered garbage.
          Two copies of a shader drift. The fix was one source, not a
          better-kept copy.
        </p>
        <p>
          The repository now has {data.counts.slangFiles} Slang modules,
          compiled by <C>npm run shaders</C>. <C>npm run shaders:check</C> fails
          if the generated WGSL is out of date.
        </p>
      </Section>

      <Section title="From source to pipeline">
        <Flow
          label="Shader compilation and linking"
          steps={[
            {
              title: "Compile",
              body: (
                <>
                  <C>slangc</C> turns <C>packages/core/src/**/*.slang</C> into
                  WGSL and reflection JSON, checked in under <C>generated/</C>.
                </>
              ),
            },
            {
              title: "Make units",
              body: "A unit is WGSL with a name and a symbol table: what it defines, what it uses. Front ends make more units at run time.",
            },
            {
              title: "Link across a boundary",
              body: "A boundary names what one side exports and what the other must define, with signatures. Each required symbol is defined exactly once.",
            },
            {
              title: "Make the pipeline",
              body: "Pipelines come from links and are cached by the linked code, compiled asynchronously. A draw whose pipeline isn't ready is skipped, not stalled. A draw under a transform-graph route links a variant for the route's shape through routeVertex, the same way.",
            },
          ]}
        />
        <p>
          Compiler errors map back to a unit and its own line. Today's linker
          joins checked units in order. Others can sit behind the same
          interface: Slang module linking, WESL-style imports, or WGSL linking
          if the language gets it.
        </p>
      </Section>

      <Section title="Three routes for a user shader">
        <p>
          All three end the same way: WGSL that joins through the linker. They
          differ in when Slang runs, and so in what a page pays when it loads.
        </p>
        <Figure caption="Every route ends in the same linker, and each source's card says where its compile runs, and so who pays for it. A style's route never reaches the worker.">
          <ShaderRoutes />
        </Figure>
        <DataTable
          label="Routes for a user shader and what each costs at load"
          columns={[
            { head: "Route", cell: (r) => <strong>{r.route}</strong> },
            { head: "How", cell: (r) => r.how },
            { head: "Cost at load", cell: (r) => r.cost },
          ]}
          rows={routes}
        />
        <Generated
          from={
            <>
              a library build and the setup store on the machine that built this
              page
            </>
          }
        />
        <p>
          With Brotli at its highest setting, the compiler's WebAssembly comes
          to about 7.4 MB, measured once. What a reader actually downloads
          depends on what the host serves, and the host has to serve these files
          itself. The default path is <C>/slang-wasm/</C>.
        </p>
        <p>
          On any route, content draws with its default material until its
          pipelines have compiled, in the background. If they fail, it stays
          that way, and the error is reported with its line.
        </p>
      </Section>

      <Section title="3D Tiles styling">
        <p>
          Styling is a common use, so it doesn't pay for the compiler. The 1.x
          style language compiles straight to WGSL in TypeScript, and never
          loads Slang. The only way to reach the compiler is the dynamic import
          inside <C>CustomShader.fromSlang</C>.
        </p>
        <Flow
          label="How a 3D Tiles style compiles"
          steps={[
            {
              title: "Compile the expressions",
              body: (
                <>
                  <C>compileStyleExpression</C> parses each expression, types it
                  as number, boolean, vector or color, and writes WGSL.
                </>
              ),
            },
            {
              title: "Write the stages",
              body: (
                <>
                  <C>FeatureStyle</C> writes a <C>vertexMain</C> that hides
                  features and a <C>fragmentMain</C> that applies color.
                </>
              ),
            },
            {
              title: "Hand it over",
              body: (
                <>
                  It passes that WGSL to <C>CustomShader</C>'s <C>wgsl</C>{" "}
                  option, the same as a shader written by hand.
                </>
              ),
            },
            {
              title: "Link",
              body: "The stages join through the linker, and pipelines are made from the link.",
            },
          ]}
        />
        <p>
          A feature with <C>show</C> false, or a color with alpha 0, is hidden
          by collapsing its triangles in the vertex stage. So it's gone from
          every pass: depth, shadows and picking.
        </p>
        <h3>Strings</h3>
        <p>
          Strings aren't on the GPU, so a tile's string columns upload as
          numbers: each string's id, from one table shared by every tile and
          style. A literal compiles to its id, so{" "}
          <C>{"${name} === 'Main St'"}</C>, <C>!==</C> and the keys of{" "}
          <C>match()</C>, a 2.0 addition from the vector language, are integer
          tests. Only the columns a style reads are uploaded, so an unstyled
          scene pays nothing for its strings.
        </p>
        <h3>Colors</h3>
        <p>
          CSS notation (<C>#ff8800</C>, <C>rgb()</C>, <C>hsl()</C> and named
          colors) is sRGB as written, and converts to linear with gamma 2.2
          where it becomes a value. <C>vec4</C> and plain numbers stay as they
          are, so they're linear in 2.0 and plain numbers in 1.x. Replace and
          mix blend in linear light, so they differ from 1.x on purpose, and 1.x
          isn't the reference for them.
        </p>
        <h3>Limits today</h3>
        <ul>
          <li>
            <strong>Refused, with an error naming them:</strong> regular
            expressions, string concatenation, <C>.toString()</C>,{" "}
            <C>isDefined()</C>, and <C>undefined</C> or <C>null</C>. A missing
            property reads 0 on the GPU, so it can't be told from a 0 value.
          </li>
          <li>
            <strong>Missing and null strings:</strong> both read as 0. So a null
            property and a missing one compare equal, which they don't in 1.x.
          </li>
          <li>
            <strong>Make the style first:</strong> a tile uploaded before its
            style lacks the string columns that style reads, and the engine
            reports it in <C>Engine.errors</C>. So it does for a column that
            mixes strings with numbers, or doesn't fit. Such a property reads 0,
            which makes <C>!==</C> true.
          </li>
          <li>
            <strong>String columns:</strong> a string column used as a number
            reads its id. The table holds up to {count(8_388_608)} distinct
            strings, and a style's literal that doesn't fit is an error. A
            mesh's directory holds up to 256 entries.
          </li>
          <li>
            <strong>Properties:</strong> <C>show</C> can read any number, since
            it runs per vertex and passes nothing on. <C>color</C> shares 16
            float components between stages, with its colors' own alpha, and
            beyond that the style is refused when it compiles.
          </li>
          <li>
            <strong>Reserved for the style stage:</strong> the style stage's
            outputs (<C>StyleOutputs</C>: color, opacity, show, size, offset, in
            that order) are named now, though no style stage runs yet. A style
            will write them and a custom shader read them after, then the
            engine's own stages. They take room between the stages only when a
            draw's style uses them, so today custom shaders keep all 16
            components. A test fails if a name, a type or the order changes. The
            full transport, with per-feature columns, comes with the per-draw
            allocator (CS-1421).
          </li>
          <li>
            <strong>Translucency:</strong> a color's alpha scales the
            material's, but blended translucency comes from the material, not
            yet from the style.
          </li>
          <li>
            <strong>Pipelines:</strong> each distinct style source compiles its
            own. Identical sources share them, because pipelines are cached by
            the linked code.
          </li>
          <li>
            <strong>Property textures:</strong> hiding reads properties per
            vertex, so a property stored in a texture reads 0 there.
          </li>
        </ul>
        <p className="provenance">
          <C>test/styleParity.test.ts</C> checks expressions against 1.x's{" "}
          <C>Cesium3DTileStyle</C> in Node. <C>scripts/checkBundle.mjs</C>{" "}
          builds an app that styles 3D Tiles, and fails if Slang's modules
          aren't in a lazy chunk.
        </p>
        <Written
          from={
            <>
              <C>packages/core/src/scene/styleExpression.ts</C>,{" "}
              <C>FeatureStyle.ts</C>, <C>CustomShader.ts</C>,{" "}
              <C>styleOutputs.ts</C> and <C>slang.ts</C>
            </>
          }
          on="2026-11-29"
        />
      </Section>

      <Section title="The user contract">
        <p className="provenance">
          Superseded in part, as a plan (2026-11-13): the next section's core IR
          replaces a WGSL-level contract for users' styles, transforms and
          functions. Engine kernels stay Slang, compiled offline. What follows
          describes what is built today.
        </p>
        <p>
          The contract is specified at the WGSL level: struct layouts and
          entry-point signatures, versioned. Slang is the first-class way to
          write against it, and raw WGSL or a node system can target the same
          contract. The boundary's structs come from Slang reflection, and{" "}
          <C>test/linker.test.ts</C> checks the generated WGSL against the
          declared functions.
        </p>
        <p>
          Open question: how stable exported names are across Slang releases.
          Slang suffixes names, such as <C>records_0</C>.
        </p>
      </Section>

      <Section title="What a fragment shader can read">
        <p>
          Beyond the boundary's own inputs, three groups matter to a shader that
          decides by where or how a fragment sits.
        </p>
        <ul>
          <li>
            <strong>The true position.</strong>{" "}
            <C>FragmentInput.truePositionEC</C> is where the content is,
            camera-relative like <C>positionEC</C>, before a transform-graph
            route (a vertical exaggeration, a reprojection) draws it elsewhere.
            A height or a distance that is a property of the content, not of the
            picture, is read from it. Where nothing moves the draw it is{" "}
            <C>positionEC</C>.
          </li>
          <li>
            <strong>The globe&apos;s own shader.</strong> <C>Globe.shader</C>{" "}
            takes the same stages for the terrain or the ellipsoid, as a tileset
            item&apos;s <C>shader</C>: set it before the tiles load or after,
            and the loaded ones change at once. Under an exaggeration it reads
            both the true and the drawn position, so a lookup keyed by height
            can take either.
          </li>
          <li>
            <strong>Clip effects.</strong> A clip set's effect tells a shader
            what the cut did, through <C>clipDistance</C> (meters to the cut,
            negative on the kept side), <C>clipFlags</C> (whether this fragment
            is removed or a ghost), <C>clipId</C> (which set reports) and{" "}
            <C>clipParams</C> (the set&apos;s own four numbers). A shader can
            glow or fade near a cut, or shade a ghost its own way. Where no set
            reports, distance is 3.4e38 and the id is all ones.
          </li>
        </ul>
        <h3>A finding: height visuals</h3>
        <p>
          The vertical exaggeration example&apos;s &quot;Height visuals&quot;
          panel keys a tint, contours and a height haze to true height or to
          drawn height, side by side. Keyed to true height, the tint and the
          haze match the legend, at ×1 to ×10. Keyed to drawn height they
          don&apos;t: at ×10 the color reads ten times the height the legend
          names. So a shader that colors by height reads <C>truePositionEC</C>.
          The <a href={docsHref("transform-graph")}>Transform graph tab</a> has
          the exaggeration.
        </p>
        <Written
          from={
            <>
              <C>packages/core/src/globe/Globe.ts</C>,{" "}
              <C>packages/core/src/scene/CustomShader.ts</C> and{" "}
              <C>packages/core/src/scene/world/clips.ts</C>
            </>
          }
          on="2026-11-12"
        />
      </Section>

      <Section title="Keeping the GPU safe">
        <p>
          The GPU is shared with every other app on the machine, and a hung
          shader resets it for all of them. So every shader loop is bound by a
          constant, never by a count read from a buffer, with an early{" "}
          <C>break</C>, and every buffer index is clamped.
        </p>
        <p>
          On Metal, Chrome adds a loop guard to Slang's loops, which the Spec
          extensions tab covers. <C>scripts/dumpMsl.mjs</C> shows the Metal a
          kernel becomes, and it's read before a changed kernel's first browser
          run.
        </p>
        <Written
          from="the design note docs/design/shaders.md, and AGENTS.md"
          on="2026-11-08"
        />
      </Section>

      <Section title="WGSL in, a private lowering inside: planned">
        <p>
          WGSL is the engine&apos;s input for styling and shading, and Slang is
          the language to author it in (owner, 2026-11-27). There is no public
          intermediate format: an earlier plan for one, the core IR, is
          superseded. <ProjectState id="CS-10" />. A host application hands the
          engine WGSL with the declarations it reads (attributes, metadata,
          instances, uniforms and textures, and per-feature tables), and the
          engine links it by name and writes each renderer&apos;s code. The
          design is in <C>docs/design/wgsl-input.md</C>; almost none of it is
          built.
        </p>
        <ul>
          <li>
            <strong>Where WGSL comes from.</strong> Slang compiled when the
            application is built (the recommended route), Slang compiled in the
            page by Slang&apos;s WebAssembly compiler, which the page loads
            itself, or WGSL written by hand. The engine will no longer carry the
            Slang compiler: today <C>CustomShader.fromSlang</C> loads it. Styles
            come from cesium-runtime, the engine&apos;s Rust styling runtime
            compiled to WebAssembly.
          </li>
          <li>
            <strong>Validated before it links.</strong> WGSL a page hands the
            engine goes through <Cite id="naga" />, loaded on first use in a
            worker: it is parsed and validated, every loop must be bounded by a
            constant, and every buffer index clamped. A host application may
            lift the loop check only for its own code (planned, CS-58). After a
            lost device the engine makes its render context again on the
            replacement device, and a stage that ran with unbounded loops stays
            off until the host turns it back on (<C>enabled</C>;{" "}
            <C>Engine.suspended</C> says why), so a stage that hangs can&apos;t
            lose the device twice on its own. The experimental{" "}
            <C>Engine.onContextRestored</C> tells the host once that context is
            ready, with <C>Engine.suspended</C> as its detail. Content a world
            held on the lost device isn&apos;t restored yet. Shaders that arrive
            with content never skip the check. A refusal names the line in the
            author&apos;s own source and says what to write instead. A page that
            hands the engine no WGSL never downloads naga on WebGPU.
          </li>
          <li>
            <strong>Each renderer&apos;s code.</strong> WebGPU takes the linked
            WGSL. On WebGL 2, naga writes GLSL ES 3.00 for each hook function,
            spliced into the engine&apos;s own entry points; a spike confirms
            the route first. Native targets take naga&apos;s other writers.
          </li>
          <li>
            <strong>Styling languages.</strong> 3D Tiles styles, MapLibre
            expressions, shapefile layers and MVT styles lower, inside
            cesium-runtime, to a small private tree. It is evaluated on the CPU
            a column at a time over a content&apos;s feature table, never once
            per feature, and written as WGSL for the engine. CesiumJS 1.x gets
            no shader code from it: 1.x takes the evaluated results as data and
            does its own shading. The tree, its column evaluator and its WGSL
            writer are built, with readback tests on WebGPU; no styling language
            lowers to it yet. Its math (sines, logarithms, powers) goes through
            one pinned library, pxfm, checked against CORE-MATH&apos;s correctly
            rounded results. On those test values, about 4,500 of them, the
            runtime&apos;s native build on Apple silicon and its WebAssembly
            build give the same bits. A second run, of about 82,000 results from
            seeded inputs, adds a native x86-64 build (on an Apple silicon Mac,
            without a fused multiply-add) and found one difference, in powers of
            zero and infinity, which the module now decides itself. That is a
            sample, not a guarantee: pxfm takes different arithmetic on
            different processors, and the paths an x86-64 chip with fused
            multiply-add takes are checked only where a continuous-integration
            runner has run them. Slang is the expressive styling language: a
            style is a type that implements an interface (show, color, size and
            so on), and its yes-or-no answers reach the CPU through a small
            interpreter, which a spike measures first.
          </li>
          <li>
            <strong>What stays.</strong> Literals in a style are uniforms, so
            editing a number is instant and builds no pipeline. The CPU
            evaluation is the meaning, and the GPU&apos;s float32 code
            approximates it, checked by readback tests against each writer. The
            transform graph&apos;s compiler keeps its own private IR, built and
            in use (<C>packages/core/src/ir/</C>), with no public form.
          </li>
          <li>
            <strong>Modules people write</strong> use WESL&apos;s import and{" "}
            <C>@if</C> syntax, linked when the application is built or inside
            cesium-runtime. The engine takes plain WGSL until WESL&apos;s
            JavaScript linker is measured.
          </li>
        </ul>
        <Written
          from="the design note docs/design/wgsl-input.md, the owner's answers to CS-1458, CS-1460, CS-1462, CS-1535 to CS-1539 and CS-1778, and the code under packages/core/src/ir, packages/core/src/transform, packages/core/src/scene and cesium-runtime/crates/style-tree"
          on="2026-12-05"
        />
        <Sources ids={["naga"]} />
      </Section>

      <Section title="Live MaterialX graph editing: planned">
        <p>
          A gallery example, reviewed (CS-11: <ProjectState id="CS-11" />
          ). A MaterialX graph is edited live on a lookdev stage, in four city
          places and seven terrain places. Value edits are instant, because
          literals are uniforms. Rewiring recompiles in the background as a
          cancelable job while the last good material stays on screen. MaterialX
          stays at the edge, in a folder of its own, which the engine never
          imports. Since 2026-11-27 the plan is for its graph to lower to WGSL
          at the edge, with literals as uniforms (CS-63), and for noise to come
          from a WGSL module, and the example reads MaterialX XML with its own
          reader and a generated definitions table. The engine gains OpenPBR
          tier 1 (emission in nits first) and tier 2 (fuzz, anisotropy,
          tangents), a fragment hook on the globe surface (height, slope,
          aspect, water, latitude, camera distance) and a water mask from
          quantized-mesh data.
        </p>
        <Written
          from="the MaterialX live graph editing plan, project CS-11"
          on="2026-11-28"
        />
      </Section>

      <Section title="Still to write">
        <ul>
          <li>The contract's stages and helpers, with an example.</li>
          <li>Measured cost of Slang against hand-written WGSL, per kernel.</li>
          <li>Slang's WGSL backend gaps, and which kernels stay in WGSL.</li>
        </ul>
      </Section>
    </Page>
  );
}
