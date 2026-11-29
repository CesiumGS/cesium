// The six SimReady samples CS-900 compared the readers over, and the files
// each one is read with: shared by serve.mjs (the Lab harness) and
// oracle.ts (CS-914's test oracle). The samples are data in the setup store
// (npm run setup), never in the repository. Node only. Spike code; not part
// of @cesium/next.

import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

/** Where the setup store keeps the samples (SIMREADY_DIR overrides it). */
export const simreadyDirectory = (): string =>
  process.env["SIMREADY_DIR"] ??
  join(homedir(), ".cesium-bench", "simready", "foundation-1abf3ae2");

/** The six samples: one root layer per asset, as CS-833 measured them. */
export const SAMPLES: readonly (readonly [id: string, root: string])[] = [
  [
    "copper_brushed",
    "common_assets/materials/copper_brushed/simready_usd/copper_brushed.usda",
  ],
  [
    "alcohol_a01",
    "common_assets/props_general/alcohol_a01/simready_usd/sm_alcohol_a01_01.usd",
  ],
  [
    "apple_a01",
    "common_assets/props_general/apple_a01/simready_usd/sm_apple_a01_01.usd",
  ],
  [
    "industrialplasticpallet_a01",
    "common_assets/props_general/industrialplasticpallet_a01/simready_usd/industrialplasticpallet_a01.usd",
  ],
  [
    "obs_lamp_revolute_a01",
    "common_assets/props_general/obs_lamp_revolute_a01/simready_usd/sm_obs_lamp_revolute_a01_01.usda",
  ],
  [
    "traffic_cone_chn_red",
    "common_assets/props_general/traffic_cone_chn_red/simready_usd/sm_traffic_cone_chn_red_01.usd",
  ],
];

/**
 * Every USD layer under a sample's simready_usd folder, relative to the
 * data folder; none when the folder isn't there.
 */
export function sampleFiles(
  root: string,
  data = simreadyDirectory(),
): string[] {
  const top = join(
    data,
    root.slice(0, root.indexOf("simready_usd") + "simready_usd".length),
  );
  const out: string[] = [];
  if (!existsSync(top)) {
    return out;
  }
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) {
        walk(p);
      } else if (/\.(usd|usda|usdc|usdz)$/.test(e.name)) {
        out.push(relative(data, p).split(sep).join("/"));
      }
    }
  };
  walk(top);
  return out.sort();
}
