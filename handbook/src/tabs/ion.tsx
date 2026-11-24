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
            Fetch failures: the fetch provider renews a credential after a 401
            and retries that request once (CS-809,{" "}
            <C>packages/core/src/io/fetchProvider.ts</C>). There is still no
            timeout or retry beyond that, and a failed tile stays failed for the
            session. Planned: a timeout from observed latency, and retries with
            backoff (CS-146 and CS-147).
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
