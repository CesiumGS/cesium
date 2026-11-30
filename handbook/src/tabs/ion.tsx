import { IonFlow } from "../flows.tsx";
import { C, DataTable, Figure, Page, Section, Written } from "../parts.tsx";

const ASSETS = [
  {
    use: "Default imagery",
    how: "Bing Maps Aerial through ion (asset 2), BingImagery.fromIon",
  },
  { use: "Terrain", how: "Cesium World Terrain (asset 1), quantized-mesh" },
  {
    use: "Night imagery",
    how: "NASA's Black Marble (asset 3812), IonTmsImagery.fromIon",
  },
  {
    use: "The Moon",
    how: "Cesium Moon Terrain (asset 2684829), loadIonMoonMap",
  },
  {
    use: "Photorealistic tiles",
    how: "An external 3DTILES asset, proxied by ion. The URL carries that service's key, and requests send no ion token",
  },
];

const PIECES = [
  {
    piece: "The asset resolver",
    where: "ionResolver",
    seam: "AssetResolver, the content-source seam's: a reference in; where the asset lives, its renewable credential, its credits and its kind out",
  },
  {
    piece: "ion's imagery and the Bing lookup",
    where: "IonTmsImagery, BingImagery",
    seam: "ImageryProvider, the globe's",
  },
  {
    piece: "The Moon's map",
    where: "loadIonMoonMap",
    seam: "Core composes the map from wherever Cesium Moon Terrain is served; ion only says where",
  },
  {
    piece: "The Viewer's default content",
    where: "ionProfile",
    seam: "ContentProfile: terrain, imagery, night lights and the Moon's map by role, and ion's resolver for tilesets by reference",
  },
];

const ASKS = [
  {
    ask: "Add Timing-Allow-Origin to assets.ion.cesium.com",
    why: "Browsers hide per-request timing from clients without it, and protocol-aware request scheduling wants that timing. Google's tile host already sends it.",
    state: "To ask",
  },
  {
    ask: "The distribution of real users' bandwidth and latency",
    why: "To choose the default budgets for slow and fast links.",
    state: "To ask",
  },
];

export function Ion() {
  return (
    <Page
      tab="ion"
      title="Cesium ion"
      lede={
        <>
          ion is the default source of terrain, imagery and tilesets, and it is
          a module the host application can replace. The engine imports none of
          it: ion implements the interfaces the engine owns, beside any service
          the host supplies. 1.x builds in a default token. 2.0 builds in none
          yet, so the application brings one.
        </>
      }
    >
      <Section title="A module a host can replace">
        <p>
          ion lives in its own package, <C>@cesium/ion</C>, also published
          through the umbrella as <C>@cesium/next/ion</C>. The engine's core has
          no ion code, and its import-boundary test fails on any ion name,
          server or import found in its code, but for the asset reference's{" "}
          <C>ion</C> key and ion's reserved resolver ID. A host that serves
          content from its own systems adds its own resolver for its own
          references, and leaves ion out of its bundle.
        </p>
        <DataTable
          label="ion's pieces and the interfaces they implement"
          columns={[
            { head: "Piece", cell: (r) => r.piece },
            { head: "Where", cell: (r) => <C>{r.where}</C> },
            { head: "Interface", cell: (r) => r.seam },
          ]}
          rows={PIECES}
        />
        <p>
          A Viewer's default content is a content profile, and ion's is one line
          away:{" "}
          <C>
            Viewer.create(element, {"{"} content: ionProfile({"{"} token {"}"}){" "}
            {"}"})
          </C>
          , with <C>ionProfile</C> from <C>@cesium/next/ion</C>. The Viewer
          knows no provider, and the umbrella's ui entry re-exports it
          unchanged. With no profile, a Viewer shows the ellipsoid, the stars
          and the small Moon map the ui package ships, and makes no request for
          content. ion's code loads when a Viewer first asks for one of its
          pieces: at start for the imagery, the night lights and the Moon's map
          unless the application gives or turns off all three. A piece that
          fails warns, naming its role, and the Viewer goes on without it. A
          host's own service is a profile of its own, with its resolver written
          with <C>defineResolver</C> and checked with <C>checkResolver</C>,
          which ion's resolver and a host's test resolver both pass. A second
          ion token is a second ion resolver with an ID of its own; a token is
          never part of a reference.
        </p>
      </Section>

      <Section title="How an asset resolves">
        <Figure caption="A token goes to ion requests and nothing else. After the endpoint, requests carry the short-lived asset token, not the application's.">
          <IonFlow />
        </Figure>
        <p>
          <C>ionDefaults</C> holds the token and server, and a call's options
          override them. A self-hosted server is one setting away. The asset
          token renews by itself: a request refused with a 401 asks ion for the
          endpoint again and retries once. ion's resolver names an asset with
          the version its URL carries (<C>ion:96188:v3</C>), so a new version of
          the data gets new feature IDs, and the Viewer passes that name to a
          tileset (<C>TilesetOptions.name</C>). An asset whose URL carries no
          version gets no name, and its feature IDs last for one session unless
          the application names the content.
        </p>
      </Section>

      <Section title="What uses it">
        <DataTable
          label="ion assets in use"
          columns={[
            { head: "Use", cell: (r) => r.use },
            { head: "How", cell: (r) => r.how },
          ]}
          rows={ASSETS}
        />
      </Section>

      <Section title="Handling tokens">
        <p>
          A token goes to ion requests and nothing else. It is never written
          into code, logs, URLs, test output, screenshots or builds. Examples
          take theirs from Dyno's token setting, or from <C>.env.local</C> in
          development only, and production builds never contain it.
        </p>
      </Section>

      <Section title="What we'd ask of ion">
        <DataTable
          label="Asks of ion"
          columns={[
            { head: "Ask", cell: (r) => r.ask },
            { head: "Why", cell: (r) => r.why },
            { head: "State", cell: (r) => r.state },
          ]}
          rows={ASKS}
        />
        <Written
          from="packages/ion, packages/core/src/io/requestPath.ts, packages/core/src/source/types.ts, packages/ui/src/viewerContent.ts, docs/design/content-profiles.md and the follow-up items for other teams (project CS-19)"
          on="2026-11-29"
        />
      </Section>

      <Section title="Still to write">
        <ul>
          <li>
            Fetch failures: since 2026-11-24 every tile request and tileset JSON
            request the engine makes itself has three timers (15 s to the
            response headers, 10 s between chunks of the body, and a deadline
            for the whole body from its stated size), so a request that stops
            answering fails instead of waiting. The fetch provider renews a
            credential after a 401 and retries that request once (CS-809,{" "}
            <C>packages/core/src/io/fetchProvider.ts</C>). Since 2026-11-25 each
            origin&apos;s timers come from what it has delivered: after 8
            requests, 4 times the 95th-percentile time to the headers (within 5
            to 30 s) and 4 times the 95th-percentile longest gap between chunks
            (within 5 to 20 s), and the body deadline became one hard cap of 180
            s per request, so a slow body that keeps delivering is never cut
            off. A 429, a 503 or a timeout narrows the origin&apos;s request
            window, and a <C>Retry-After</C> pauses requests to it. There's no
            retry of a failed tile yet, and it stays failed for the session.
            Planned: retries with backoff inside the origin&apos;s retry budget
            (CS-147), a refresh after a 403 as well, and timers and retries for
            the endpoint request itself.
          </li>
          <li>
            How ion's archive and tiling pipelines fit with design content.
          </li>
          <li>Session semantics for Photorealistic 3D Tiles.</li>
        </ul>
      </Section>
    </Page>
  );
}
