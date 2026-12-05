// Fetches CS-1836's recorded images into the spike's store (store.mjs),
// outside the repository, makes the WebP sets from them with cwebp, and
// writes where each set came from to data/sources.json. A file already in the
// store is kept. Nothing fetched or made is committed.
//
//   node spikes/image-decode/fetch.mjs
//
// Needs cwebp (libwebp's encoder) on the PATH for the WebP sets.
//
// - imagery-jpeg: 24 orthoimagery tiles (256 × 256 JPEG, zoom 16) around one
//   city center, from the USGS National Map's "USGS Imagery Only" tile
//   service. A US government work, public domain; credit "USDA, USGS The
//   National Map: Orthoimagery" (the service's copyright text). Read
//   2026-12-05.
// - terrain-png: 16 terrain tiles (256 × 256 PNG, Terrarium height encoding,
//   zoom 13) around the same center, from Terrain Tiles on AWS (Mapzen and
//   Tilezen's terrain tiles, open data). In the United States they come from
//   USGS 3DEP, public domain; the attribution the project asks for is in
//   tilezen/joerd's docs/attribution.md. Read 2026-12-05.
// - texture-png: 4 of the Flight Helmet's textures (2048 × 2048 PNG) from
//   KhronosGroup/glTF-Sample-Assets at a pinned commit. CC0 1.0 (the model's
//   README). Read 2026-12-05.
// - texture-jpeg: 6 of A Beautiful Game's textures (JPEG) from the same
//   commit. CC BY 4.0, © 2020 ASWF (MaterialX Project) and © 2022 Ed Mackey
//   (the model's README). Read 2026-12-05.
// - imagery-webp, texture-webp: the JPEG sets made lossy WebP by cwebp
//   (-q 80). terrain-webp, texture-webp-lossless: the PNG sets made lossless
//   WebP by cwebp (-lossless -exact). Each keeps its source's license.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { spikeStore } from "./store.mjs";

const READ = "2026-12-05";
/** The tiles' center, degrees (CS-1794's city center). */
const CENTER = { lon: -75.1652, lat: 39.9526 };
const USGS =
  "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
const TERRAIN =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const SAMPLES_COMMIT = "e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea";
const SAMPLES = `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/${SAMPLES_COMMIT}/Models`;
const FLIGHT_HELMET = [
  "FlightHelmet_Materials_GlassPlasticMat_BaseColor.png",
  "FlightHelmet_Materials_LensesMat_BaseColor.png",
  "FlightHelmet_Materials_MetalPartsMat_Normal.png",
  "FlightHelmet_Materials_RubberWoodMat_OcclusionRoughMetal.png",
];
const BEAUTIFUL_GAME = [
  "Chessboard_base_color.jpg",
  "Chessboard_normal.jpg",
  "Chessboard_ORM.jpg",
  "King_white_base_color.jpg",
  "King_white_normal.jpg",
  "King_white_ORM.jpg",
];
const LOSSY = ["-q", "80"];
const LOSSLESS = ["-lossless", "-exact"];

function tileAt(z) {
  const n = 2 ** z;
  const r = (CENTER.lat * Math.PI) / 180;
  return [
    Math.floor(((CENTER.lon + 180) / 360) * n),
    Math.floor(
      ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n,
    ),
  ];
}

/** A block of tiles at zoom z, `w` wide and `h` high, around the center. */
export function tileBlock(z, w, h) {
  const [cx, cy] = tileAt(z);
  const out = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      out.push([z, cx - (w >> 1) + dx, cy - (h >> 1) + dy]);
    }
  }
  return out;
}

async function fetchTo(url, path) {
  if (existsSync(path)) {
    return;
  }
  // A generic client name: nothing about the person or project.
  const response = await fetch(url, {
    headers: { "User-Agent": "image-decode-spike" },
  });
  if (!response.ok) {
    throw new Error(`${url}: ${response.status}`);
  }
  writeFileSync(path, new Uint8Array(await response.arrayBuffer()));
}

function webp(fromDir, toDir, args) {
  mkdirSync(toDir, { recursive: true });
  for (const file of readdirSync(fromDir).sort()) {
    const out = join(toDir, `${basename(file).replace(/\.[^.]+$/, "")}.webp`);
    if (!existsSync(out)) {
      execFileSync("cwebp", ["-quiet", ...args, join(fromDir, file), "-o", out]);
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].split("/").pop())
) {
  const data = join(spikeStore(), "data");
  const dir = (name) => {
    mkdirSync(join(data, name), { recursive: true });
    return join(data, name);
  };
  const imagery = tileBlock(16, 6, 4);
  for (const [z, x, y] of imagery) {
    await fetchTo(
      USGS.replace("{z}", z).replace("{x}", x).replace("{y}", y),
      join(dir("imagery-jpeg"), `${z}-${x}-${y}.jpg`),
    );
  }
  const terrain = tileBlock(13, 4, 4);
  for (const [z, x, y] of terrain) {
    await fetchTo(
      TERRAIN.replace("{z}", z).replace("{x}", x).replace("{y}", y),
      join(dir("terrain-png"), `${z}-${x}-${y}.png`),
    );
  }
  for (const file of FLIGHT_HELMET) {
    await fetchTo(
      `${SAMPLES}/FlightHelmet/glTF/${file}`,
      join(dir("texture-png"), file),
    );
  }
  for (const file of BEAUTIFUL_GAME) {
    await fetchTo(
      `${SAMPLES}/ABeautifulGame/glTF/${file}`,
      join(dir("texture-jpeg"), file),
    );
  }
  webp(join(data, "imagery-jpeg"), join(data, "imagery-webp"), LOSSY);
  webp(join(data, "texture-jpeg"), join(data, "texture-webp"), LOSSY);
  webp(join(data, "terrain-png"), join(data, "terrain-webp"), LOSSLESS);
  webp(
    join(data, "texture-png"),
    join(data, "texture-webp-lossless"),
    LOSSLESS,
  );
  const cwebp = execFileSync("cwebp", ["-version"], { encoding: "utf8" })
    .split("\n")[0]
    .trim();
  const usgs = {
    source: USGS,
    license: "public domain (US government work)",
    credit: "USDA, USGS The National Map: Orthoimagery",
    read: READ,
  };
  const terrarium = {
    source: TERRAIN,
    license:
      "open data; US tiles from USGS 3DEP (public domain); attribution per tilezen/joerd docs/attribution.md",
    read: READ,
  };
  const helmet = {
    source: `${SAMPLES}/FlightHelmet/glTF/`,
    license: "CC0 1.0",
    read: READ,
  };
  const game = {
    source: `${SAMPLES}/ABeautifulGame/glTF/`,
    license:
      "CC BY 4.0; © 2020 ASWF (MaterialX Project), © 2022 Ed Mackey",
    read: READ,
  };
  writeFileSync(
    join(data, "sources.json"),
    JSON.stringify(
      {
        "imagery-jpeg": { ...usgs, tiles: imagery.map((t) => t.join("/")) },
        "terrain-png": { ...terrarium, tiles: terrain.map((t) => t.join("/")) },
        "texture-png": { ...helmet, files: FLIGHT_HELMET },
        "texture-jpeg": { ...game, files: BEAUTIFUL_GAME },
        "imagery-webp": { from: "imagery-jpeg", cwebp, args: LOSSY },
        "texture-webp": { from: "texture-jpeg", cwebp, args: LOSSY },
        "terrain-webp": { from: "terrain-png", cwebp, args: LOSSLESS },
        "texture-webp-lossless": {
          from: "texture-png",
          cwebp,
          args: LOSSLESS,
        },
      },
      null,
      1,
    ),
  );
  console.log(`inputs in ${data}`);
}
