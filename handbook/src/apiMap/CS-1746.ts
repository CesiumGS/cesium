import type { ApiRow } from "../apiMap.ts";

// Gallery examples load iTwin iModels through a loader the host supplies
// (CS-1746), as they load ion assets (CS-1750).
export default [
  {
    group: "network",
    next: ["resolveITwinIModel"],
    supporting: [],
    status: "new",
    note: "An example in Dyno's gallery asks its host for an iTwin iModel (`ExampleContext.itwin`) instead of calling `resolveITwinIModel` with a share key: the host keeps the key (pasted, or `.env.local` in development), resolves the latest complete 3D Tiles export, adds it to the example's viewer, and rejects with a reason (no key, refused, not found, no export, unavailable) and a sentence with no key in it. The example never sees the key or the export's signed link. A model's frame is what its own tileset.json declares (`tilesetGeoreference`); the design globe says \"Can't tell\" where the file says nothing.",
  },
] satisfies readonly ApiRow[];
