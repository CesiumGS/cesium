import { IonFlow } from "../flows.tsx";
import { C, DataTable, Figure, Page, Section, Written } from "../parts.tsx";

const ASSETS = [
  { use: "Default imagery", how: "BingImagery.fromIon(2) in the Viewer" },
  { use: "Terrain", how: "Cesium World Terrain, quantized-mesh" },
  {
    use: "Night imagery",
    how: "IonTmsImagery.fromIon(3812), NASA's Black Marble",
  },
  { use: "The Moon", how: "CESIUM_MOON_TERRAIN" },
  {
    use: "Photorealistic tiles",
    how: "An external 3DTILES asset, proxied by ion. The URL carries that service's key, and requests send no ion token",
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
          ion is the default source of terrain, imagery and tilesets, but it's
          optional: nothing in the engine needs it to draw. 1.x builds in a
          default token. 2.0 builds in none, so the application brings one.
        </>
      }
    >
      <Section title="How an asset resolves">
        <Figure caption="A token goes to ion requests and nothing else. After the endpoint, requests carry the short-lived asset token, not the application's.">
          <IonFlow />
        </Figure>
        <p>
          <C>ionDefaults</C> holds the token and server, and a call's options
          override them. A self-hosted server is one setting away.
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
          from="packages/core/src/io/ion.ts, packages/core/src/io/resolveUri.ts and the follow-up items for other teams (project CS-19)"
          on="2026-11-08"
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
