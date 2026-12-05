// Fetches CS-1794's recorded inputs into the spike's store (store.mjs),
// outside the repository, and writes where each came from to
// data/sources.json. A file already in the store is kept. Nothing fetched is
// committed.
//
//   node spikes/tile-decode/fetch.mjs
//
// - MVT: 22 tiles around one city center (sixteen at zoom 14, one at each of
//   zooms 6, 8 and 10 to 13), from OpenFreeMap's public instance, at one
//   pinned planet build. OpenStreetMap data (ODbL 1.0) in the OpenMapTiles
//   schema; attribution "OpenFreeMap © OpenMapTiles Data from OpenStreetMap"
//   (the TileJSON's). Read 2026-12-05.
// - GeoJSON: Natural Earth's 1:10m admin-1 states and provinces (about
//   41 MB), at a pinned commit of nvkelso/natural-earth-vector. Public domain
//   (its LICENSE.md). Read 2026-12-05.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spikeStore } from "./store.mjs";

const PLANET =
  "https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf";
const NATURAL_EARTH =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_10m_admin_1_states_provinces.geojson";
const READ = "2026-12-05";
/** The tiles' center, degrees (a city center; any dense area serves). */
const CENTER = { lon: -75.1652, lat: 39.9526 };

function tileAt(z) {
  const n = 2 ** z;
  const r = (CENTER.lat * Math.PI) / 180;
  return [
    Math.floor(((CENTER.lon + 180) / 360) * n),
    Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n),
  ];
}

export function tileList() {
  const out = [];
  const [x14, y14] = tileAt(14);
  for (let dx = -2; dx < 2; dx++) {
    for (let dy = -2; dy < 2; dy++) {
      out.push([14, x14 + dx, y14 + dy]);
    }
  }
  for (const z of [6, 8, 10, 11, 12, 13]) {
    out.push([z, ...tileAt(z)]);
  }
  return out;
}

async function fetchTo(url, path) {
  if (existsSync(path)) {
    return;
  }
  // A generic client name: nothing about the person or project.
  const response = await fetch(url, {
    headers: { "User-Agent": "tile-decode-spike" },
  });
  if (!response.ok) {
    throw new Error(`${url}: ${response.status}`);
  }
  writeFileSync(path, new Uint8Array(await response.arrayBuffer()));
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const data = join(spikeStore(), "data");
  mkdirSync(join(data, "mvt"), { recursive: true });
  for (const [z, x, y] of tileList()) {
    await fetchTo(
      PLANET.replace("{z}", z).replace("{x}", x).replace("{y}", y),
      join(data, "mvt", `${z}-${x}-${y}.mvt`),
    );
  }
  await fetchTo(NATURAL_EARTH, join(data, "ne_10m_admin_1_states_provinces.geojson"));
  writeFileSync(
    join(data, "sources.json"),
    JSON.stringify(
      {
        mvt: {
          source: PLANET,
          license: "ODbL 1.0 (OpenStreetMap data); OpenMapTiles schema",
          attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
          read: READ,
          tiles: tileList().map((t) => t.join("/")),
        },
        geojson: {
          source: NATURAL_EARTH,
          license: "public domain (Natural Earth)",
          read: READ,
        },
      },
      null,
      1,
    ),
  );
  console.log(`inputs in ${data}`);
}
