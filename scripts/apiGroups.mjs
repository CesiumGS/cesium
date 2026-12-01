// How the API reference groups the public API (scripts/apiReference.mjs). The
// groups are by entry point, then by domain, so a reader works down from "which
// import" to "which part of the engine" rather than through one flat list.
//
// A symbol's group comes from, in order:
//
//   1. OVERRIDES: its name (`Name`, or `entry:Name` outside the core entry
//      point), for a symbol that belongs elsewhere than its file says.
//   2. RULES: the rule whose `entry` matches and whose `from` (a path prefix
//      ending in `/`, or a whole file) is where the symbol is declared. The
//      longest `from` wins, so a file's rule beats its folder's, and the
//      order of the rules means nothing.
//
// The rules and overrides are not a table here. They are fragments, one file
// of `scripts/apiGroups/rules/` each (CS-1602, as CS-1496 did for the
// registries in test/registry/), so two branches that each add a rule edit
// two files and merge. A branch adds a fragment named for its item (for
// example `CS-1500.mjs`) whose default export is `{ rules, overrides }`, both
// optional, and edits no other branch's file. The groups below stay one
// table: a new group is a rare, deliberate change that needs a place in the
// reference's order.
//
// There is no catch-all. A symbol that matches nothing is reported by the
// generator and shown under "Unmapped", and test/apiReference.test.ts fails
// until a rule is added in a fragment. A rule or override that matches
// nothing is reported too, with the fragment that holds it, so the rules
// don't collect dead lines. Two fragments that give a folder or file, or a
// name, a rule each fail the same test, naming both files.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";


/** The entry points, in the order the reference lists them. */
export const ENTRIES = [
  {
    id: ".",
    title: "Core",
    import: "cesium",
    blurb:
      "The engine: worlds, views, cameras, the transform graph, streaming and the globe. It imports none of the other entry points; the b-rep, georeference, function-map and geometry-query code has entries of its own.",
  },
  {
    id: "ui",
    title: "Widgets",
    import: "cesium/ui",
    blurb: "The Viewer and the panels that attach to an engine.",
  },
  {
    id: "frames",
    title: "Frames",
    import: "cesium/frames",
    blurb:
      "The reference-frame tree, curvilinear and switch frames, coordinates, accuracy, ephemerides and trajectories.",
  },
  {
    id: "time",
    title: "Time",
    import: "cesium/time",
    blurb: "Instants, clocks, leap seconds, and the Sun and Moon by time.",
  },
  {
    id: "crs",
    title: "Projections",
    import: "cesium/crs",
    blurb:
      "PROJ, coordinate reference systems, and engineering frames with alignments.",
  },
  {
    id: "measure",
    title: "Measurement",
    import: "cesium/measure",
    blurb: "Measuring between points, with an accuracy statement.",
  },
  {
    id: "gpu",
    title: "GPU",
    import: "cesium/gpu",
    blurb:
      "The GPU layer, for hosts that share a device, tools and tests: the device, what it reports and its limits. Main thread only.",
  },
  {
    id: "brep",
    title: "B-reps",
    import: "cesium/brep",
    blurb:
      "Boundary representations: the render form, building, validating, tessellating and sectioning. The main entry imports none of it.",
  },
  {
    id: "caps",
    title: "Section caps",
    import: "cesium/caps",
    blurb:
      "The caps that close a clip: exact for a b-rep, from the triangles for a mesh. It loads the b-rep sectioning code.",
  },
  {
    id: "georeference",
    title: "Georeference",
    import: "cesium/georeference",
    blurb:
      "Vertical exaggeration, height offset and flattening; the map projections as transform nodes; geocentric conversions.",
  },
  {
    id: "geometry",
    title: "Geometry queries",
    import: "cesium/geometry",
    blurb: "Mesh, b-rep and distance-field geometry queries per object.",
  },
  {
    id: "transforms",
    title: "Function maps",
    import: "cesium/transforms",
    blurb:
      "Bend, twist, taper, lattice, scale-about, bump, radial distortion, corridor unroll, a velocity model and live edges.",
  },
  {
    id: "ion",
    title: "Cesium ion",
    import: "cesium/ion",
    blurb:
      "Cesium ion as a module: its asset resolver, its imagery and the Moon's map. The engine imports none of it.",
  },
];

/** The groups, in the order the reference lists them within each entry. */
export const GROUPS = [
  {
    id: "core.engine",
    entry: ".",
    title: "Engine & views",
    blurb: "The engine, its views and targets, and the device it runs on.",
  },
  {
    id: "core.world",
    entry: ".",
    title: "Worlds & scene items",
    blurb:
      "A world and what goes in it: meshes, models, lights, and where they are placed.",
  },
  {
    id: "core.transform",
    entry: ".",
    title: "Transform graph & routes",
    blurb:
      "Nodes, routes, queries in any node (points, measurements, accuracy along a route) and the curvilinear map types a curvilinear edge takes.",
  },
  {
    id: "core.transforms",
    entry: "transforms",
    title: "Built-in transforms",
    blurb:
      "Bend, twist, taper, lattice, scale-about, bump, radial distortion, corridor unroll, a velocity model, and live edges for a slider.",
  },
  {
    id: "core.georeference",
    entry: "georeference",
    title: "Georeference & geo transforms",
    blurb:
      "Vertical exaggeration, height offset and flattening on an ellipsoid; UTM, transverse Mercator, Lambert and web Mercator nodes; geocentric conversions; Georeference.",
  },
  {
    id: "core.clipping",
    entry: ".",
    title: "Clipping",
    blurb: "World clip sets and their effects.",
  },
  {
    id: "core.caps",
    entry: "caps",
    title: "Section caps",
    blurb:
      "The caps that close a cut: exact for a b-rep, from the triangles for a mesh, and the scheduler that rebuilds them.",
  },
  {
    id: "core.camera",
    entry: ".",
    title: "Cameras & controllers",
    blurb: "The camera, its rig and frame resolver, and the controllers.",
  },
  {
    id: "core.rendering",
    entry: ".",
    title: "Rendering, shading & sky",
    blurb:
      "Custom shaders, post stages, the observer's exposure, lighting and the atmosphere.",
  },
  {
    id: "core.tiles",
    entry: ".",
    title: "Tiles & streaming",
    blurb: "3D Tiles: the tileset, its selection, budgets and pipeline.",
  },
  {
    id: "core.globe",
    entry: ".",
    title: "Globe & terrain",
    blurb: "The globe, imagery providers, terrain and terrain regions.",
  },
  {
    id: "core.queries",
    entry: ".",
    title: "Queries, picking & identity",
    blurb: "Spatial queries, rays, picking and stable identity.",
  },
  {
    id: "core.geometry",
    entry: "geometry",
    title: "Geometry queries",
    blurb: "Mesh, B-rep and distance-field geometry per object.",
  },
  {
    id: "core.brep",
    entry: "brep",
    title: "B-reps",
    blurb: "Boundary representations: building, validating and tessellating.",
  },
  {
    id: "core.vector",
    entry: ".",
    title: "Vector & styling",
    blurb: "Point sources, vector layers and their styles.",
  },
  {
    id: "core.io",
    entry: ".",
    title: "Loading & asset resolution",
    blurb:
      "Loading assets, glTF tables, fetching and credentials, and the resolvers that say where an asset lives.",
  },
  {
    id: "core.math",
    entry: ".",
    title: "Math & coordinates",
    blurb: "Vectors, matrices, the ellipsoid and cartographic positions.",
  },
  {
    id: "core.util",
    entry: ".",
    title: "Errors & utilities",
    blurb: "Events, bulk scheduling and the engine's errors.",
  },

  {
    id: "widgets.viewer",
    entry: "ui",
    title: "Viewer & orbit",
    blurb: "The Viewer, its options, and orbiting and zooming to a target.",
  },
  {
    id: "widgets.panels",
    entry: "ui",
    title: "Panels & inspection",
    blurb: "Credits, the inspector, the observer panel and time controls.",
  },

  {
    id: "frames.tree",
    entry: "frames",
    title: "Frame tree & routes",
    blurb: "Frames, the catalog, routes between frames, and derived frames.",
  },
  {
    id: "frames.graph",
    entry: "frames",
    title: "Curvilinear & switch frames",
    blurb:
      "Frames whose edge is a curvilinear map or a per-view switch, routes through them, and what is drawn through a curvilinear map.",
  },
  {
    id: "frames.coordinates",
    entry: "frames",
    title: "Coordinates & picking",
    blurb: "The coordinate service, framed points and picked placements.",
  },
  {
    id: "frames.accuracy",
    entry: "frames",
    title: "Accuracy",
    blurb: "What each frame and point can claim, and where it comes from.",
  },
  {
    id: "frames.sky",
    entry: "frames",
    title: "Sky & Earth orientation",
    blurb: "The sky state and the Earth's orientation parameters.",
  },
  {
    id: "frames.ephemeris",
    entry: "frames",
    title: "Ephemerides & trajectories",
    blurb: "Reading SPK kernels and OEM trajectories.",
  },

  {
    id: "time.instants",
    entry: "time",
    title: "Instants & clocks",
    blurb: "Instants, the clock, leap seconds and time zones.",
  },
  {
    id: "time.sun-moon",
    entry: "time",
    title: "Sun & Moon",
    blurb: "Sun and Moon positions and axes, and sidereal time.",
  },

  {
    id: "proj.engineering",
    entry: "crs",
    title: "Engineering frames & alignments",
    blurb:
      "Engineering frames, georeferencing, alignments, snapping and design picks.",
  },
  {
    id: "proj.crs",
    entry: "crs",
    title: "CRS, PROJ & grids",
    blurb:
      "Coordinate reference systems, PROJ pipelines, grids and the PROJ API.",
  },

  {
    id: "measure.measuring",
    entry: "measure",
    title: "Measuring",
    blurb: "Distances, light time, Doppler and line of sight, with accuracy.",
  },
  {
    id: "measure.constants",
    entry: "measure",
    title: "Constants",
    blurb: "Physical constants.",
  },

  {
    id: "gpu.device",
    entry: "gpu",
    title: "Device & limits",
    blurb:
      "The WebGPU device, its capabilities and its limits tier, and gpuOf, which reads an engine's device.",
  },
  {
    id: "ion.resolver",
    entry: "ion",
    title: "Assets",
    blurb:
      "Resolving ion assets: the asset resolver for the content-source seam, the lookup and its defaults.",
  },
  {
    id: "ion.imagery",
    entry: "ion",
    title: "Imagery & the Moon",
    blurb: "ion's own imagery, Bing Maps through ion, and the Moon's map.",
  },
];

/** Where a symbol that matches no rule goes, so it can be seen. */
export const UNMAPPED = {
  id: "unmapped",
  entry: "",
  title: "Unmapped",
  blurb:
    "Not in a group yet. Add a rule or an override as a fragment in scripts/apiGroups/rules/.",
};

/** The folder of rule fragments. */
const rulesDir = fileURLToPath(new URL("./apiGroups/rules/", import.meta.url));

/**
 * Reads the fragments of a folder, in file-name order: a rule gets the file
 * it came from as `fragment`. Anything in the folder but a `.mjs` file (a
 * name that starts with "." is the system's) throws, so a fragment can't be
 * skipped without a word.
 * @param {string} [dir]
 * @returns {Promise<{
 *   rules: { entry: string, from: string, group: string, fragment: string }[],
 *   overrides: Record<string, string>,
 *   overrideFragments: Record<string, string>,
 *   duplicates: string[],
 * }>}
 */
export async function loadGroupFragments(dir = rulesDir) {
  const entries = readdirSync(dir, { withFileTypes: true }).filter(
    (entry) => !entry.name.startsWith("."),
  );
  const stray = entries.filter(
    (entry) => !entry.isFile() || !entry.name.endsWith(".mjs"),
  );
  if (stray.length > 0) {
    throw new Error(
      `${dir} holds ${stray.map((e) => e.name).join(", ")}: a fragment is a .mjs file, and the folder has no subfolders`,
    );
  }
  const files = entries
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const rules = [];
  const overrides = {};
  const overrideFragments = {};
  const duplicates = [];
  const ruleAt = new Map();
  for (const file of files) {
    const { default: fragment } = await import(
      pathToFileURL(join(dir, file)).href
    );
    for (const rule of fragment.rules ?? []) {
      const key = `${rule.entry} ${rule.from}`;
      if (ruleAt.has(key)) {
        duplicates.push(
          `the rule for ${key} is in ${ruleAt.get(key)} and ${file}`,
        );
        continue;
      }
      ruleAt.set(key, file);
      rules.push({ ...rule, fragment: file });
    }
    for (const [name, group] of Object.entries(fragment.overrides ?? {})) {
      if (Object.hasOwn(overrides, name)) {
        duplicates.push(
          `the override for ${name} is in ${overrideFragments[name]} and ${file}`,
        );
        continue;
      }
      overrides[name] = group;
      overrideFragments[name] = file;
    }
  }
  return { rules, overrides, overrideFragments, duplicates };
}

const loaded = await loadGroupFragments();

/** By declaring file, the longest `from` first: `from` ending in `/` is a directory. */
export const RULES = loaded.rules.toSorted(
  (a, b) => b.from.length - a.from.length,
);

/** By name, ahead of the rules: `Name`, or `entry:Name` outside the core. */
export const OVERRIDES = loaded.overrides;

/** The fragment, in `scripts/apiGroups/rules/`, that holds each override. */
export const OVERRIDE_FRAGMENTS = loaded.overrideFragments;

/** Rules and overrides two fragments both give: the later one is ignored. */
export const FRAGMENT_DUPLICATES = loaded.duplicates;
