// The tileset's side of watertight terrain seams (CS-1734;
// globe/terrainSeams.ts): terrain draws no skirts inside the drawn set.
// Every globe tile is decoded watertight (whole-meter center, vertices on
// its seam grid, quantizedMesh.ts). When the drawn tiles change, the page
// plans, by quadtree address alone, the edges each view's drawn set and each
// view's casters stitch (`planSeams`). Each edge's stitch, and each corner
// where stitches end, is built on its own in a worker
// (`TERRAIN_STITCH_JOB`) from the few vertices it joins, and kept while its
// tiles stay drawn and resident, so a change of the drawn set builds only
// the seams it adds. An edge loses its skirt once every set that draws its
// tile has its stitch and the corners at its ends: until then the skirt
// stays, so nothing opens while a stitch is on its way.
//
// A tile's vertex buffer is shared by every view and cascade, and each draws
// its own neighbors, so stitches are draws of their own, with the views and
// casters whose drawn sets have them. A stitch triangle goes in the draw of
// the finest tile it touches, at that tile's whole-meter center
// (`holderOf`), which keeps every vertex's offset exact in float32; the
// pieces one tile holds for one set of views and casters share a draw.
//
// Not decided here (CS-1735): stitches take no part in picking, don't follow
// a morph (a tile in a LOD transition keeps its skirts, and its neighbors'
// edges toward it keep theirs, until it is done), and the drawn set's border
// edges keep their skirts.
import type { GlobeTile, TerrainJobs } from "../globe/TerrainSource.ts";
import {
  cornerCycle,
  cornerRequest,
  edgeEnds,
  edgeRequest,
  planSeams,
  pointEdgeKey,
  runStitchJob,
  seamAddress,
  stitchAttribute,
  stitchPayloadTransfer,
  STITCH_VERTEX_BYTES,
  TERRAIN_STITCH_JOB,
  type PlannedEdge,
  type PointEdge,
  type StitchJobResult,
  type StitchPayload,
  type StitchReply,
  type StitchRequest,
  type StitchVertex,
} from "../globe/terrainSeams.ts";
import { heightNormalInfo } from "../globe/heightNormal.ts";
import type { MeshData } from "../scene/meshes.ts";
import type {
  DrawHandle,
  DrawOptions,
  MeshHandle,
  TransformHandle,
} from "../scene/world/types.ts";
import type { DrawSink } from "./DrawSink.ts";
import type { Tile } from "./Tile.ts";

/** What watertight seams count (`TilesetStats.seams`, Dyno's `seams.*`). */
export interface SeamStats {
  /** Times the drawn state changed, or stitches arrived, and the seams were planned again. */
  seamUpdates: number;
  /** Main-thread time those took, with the stitches' arrival, ms in all. */
  seamCpuMs: number;
  /** Worker time the stitches took, ms in all. */
  seamWorkerMs: number;
  /** Stitch jobs posted, and the edge stitches and corner patches they built. */
  seamJobs: number;
  seamBuilds: number;
  seamCorners: number;
  /** Stitches asked for and not yet back. */
  seamPending: number;
  /** The drawn sets the last update planned (each view's, each view's casters). */
  seamSets: number;
  /** Stitch draws now, their triangles and GPU bytes, and the most bytes. */
  seamDraws: number;
  seamTriangles: number;
  seamBytes: number;
  seamBytesPeak: number;
  /** Drawn watertight tiles' edges: closed in every set, and kept on skirts. */
  seamClosedEdges: number;
  seamSkirtEdges: number;
  /** Seam ends that didn't close into a corner (the drawn sets' borders). */
  seamOpenCorners: number;
  /** Edges left unstitched in the last update's sets, by why (`SeamPlan.skipped`). */
  seamSkipBorder: number;
  seamSkipMorph: number;
  seamSkipPlain: number;
  seamSkipCover: number;
  /** Drawn tiles that weren't decoded watertight (the ellipsoid's flat tiles). */
  seamPlainTiles: number;
}

/** One draw of stitch pieces: one holder, one set of views and casters. */
interface StitchDraw {
  holder: Tile;
  view: number;
  caster: number;
  mesh?: MeshHandle;
  draw?: DrawHandle;
  bytes: number;
  triangles: number;
}

/** The seams' state (`TilesetState.seams`). */
export interface SeamState {
  /** What the drawn tiles were at the last plan (`signatureOf`). */
  signature: string;
  /** Stitches arrived since the last plan: plan again. */
  dirty: boolean;
  /** Stitches built, by key: an edge's or a corner's, with its tiles' resident heights. */
  built: Map<string, StitchReply>;
  /** Stitches asked for and not yet back. */
  pending: Set<string>;
  /** Stitch draws, by holder, masks and pieces. */
  draws: Map<string, StitchDraw>;
  /** Tile draws put on the exact path, and those with skirts taken away. */
  exact: Set<Tile>;
  skirted: Set<Tile>;
  /** Set when the tileset is destroyed: arriving stitches are dropped. */
  destroyed: boolean;
  stats: SeamStats;
}

/** What `updateSeams` reads and writes of a tileset. */
export interface SeamHost {
  readonly world: DrawSink;
  readonly state: {
    readonly source?: {
      readonly geometricError: number;
      readonly wantsHeightNormal?: () => boolean | "profile";
      /** The engine's workers; without them stitches are built on this thread. */
      readonly jobs?: TerrainJobs;
    };
    readonly transitions: ReadonlyMap<Tile, number>;
    readonly transform?: TransformHandle;
  };
}

export function seamState(): SeamState {
  return {
    signature: "",
    dirty: false,
    built: new Map(),
    pending: new Set(),
    draws: new Map(),
    exact: new Set(),
    skirted: new Set(),
    destroyed: false,
    stats: {
      seamUpdates: 0,
      seamCpuMs: 0,
      seamWorkerMs: 0,
      seamJobs: 0,
      seamBuilds: 0,
      seamCorners: 0,
      seamPending: 0,
      seamSets: 0,
      seamDraws: 0,
      seamTriangles: 0,
      seamBytes: 0,
      seamBytesPeak: 0,
      seamClosedEdges: 0,
      seamSkirtEdges: 0,
      seamOpenCorners: 0,
      seamSkipBorder: 0,
      seamSkipMorph: 0,
      seamSkipPlain: 0,
      seamSkipCover: 0,
      seamPlainTiles: 0,
    },
  };
}

const ids = new WeakMap<object, number>();
let nextId = 1;

/** A stable id for a tile, or for a tile's resident heights. */
function idOf(o: object): number {
  let id = ids.get(o);
  if (id === undefined) {
    id = nextId++;
    ids.set(o, id);
  }
  return id;
}

/** What the stitches depend on: each drawn tile, its masks, heights and morph. */
function signatureOf(
  tiles: readonly Tile[],
  transitions: ReadonlyMap<Tile, number>,
): string {
  const parts: string[] = [];
  for (const t of tiles) {
    const h = t.globe?.heights;
    parts.push(
      `${idOf(t)}:${t.viewMask}:${t.casterMask}:${h ? idOf(h) : 0}:${transitions.has(t) ? 1 : 0}`,
    );
  }
  return parts.sort().join(",");
}

/** The edge across from each edge (west, south, east, north). */
const OPPOSITE = [2, 3, 0, 1] as const;

/** The height attribute stitches carry, as the source's tiles do. */
function heightNormalOf(host: SeamHost): true | "profile" | undefined {
  const mode = host.state.source?.wantsHeightNormal?.();
  return mode === "profile" ? "profile" : mode ? true : undefined;
}

/**
 * The seams' tick: when the drawn state changed, or stitches arrived, plans
 * the seams again, asks for the stitches it lacks, and sets the draws and
 * the skirts; every tick, each stitch takes its holder's imagery, terrain
 * regions and material (`followDraw`).
 */
export function updateSeams(
  host: SeamHost,
  seams: SeamState,
  drawn: Iterable<Tile>,
): void {
  const world = host.world;
  const globes = [...new Set(drawn)].filter((t) => t.globe && t.placement);
  const signature = signatureOf(globes, host.state.transitions);
  if (signature !== seams.signature || seams.dirty) {
    const start = performance.now();
    seams.signature = signature;
    seams.dirty = false;
    plan(host, seams, globes);
    seams.stats.seamCpuMs += performance.now() - start;
    seams.stats.seamUpdates++;
  }
  followSeams(world, seams);
}

/**
 * Each stitch takes its holder's imagery, terrain regions and material
 * (`followDraw`). Every tick, a frozen selection's too: regions and imagery
 * still change while the drawn set stays put.
 */
export function followSeams(world: DrawSink, seams: SeamState): void {
  for (const s of seams.draws.values()) {
    const lead = s.holder.placement?.draws[0];
    if (lead && s.draw) {
      world.followDraw?.(s.draw, lead, { view: s.view, caster: s.caster });
    }
  }
}

/** Takes every stitch draw away, and the tiles' draws back to their skirts. */
export function removeSeams(world: DrawSink, seams: SeamState): void {
  for (const s of seams.draws.values()) {
    removeDraw(world, s);
  }
  seams.draws.clear();
  for (const tile of seams.skirted) {
    for (const draw of tile.placement?.draws ?? []) {
      world.setDrawSkirts?.(draw, 0, 0);
    }
  }
  seams.skirted.clear();
  seams.exact.clear();
  seams.built.clear();
  seams.pending.clear();
  seams.destroyed = true;
}

/** One drawn set's planned edges, and where their stitches end. */
interface SetPlan {
  bit: number;
  kind: "view" | "caster";
  tiles: Tile[];
  edges: { plan: PlannedEdge<GlobeTile>; key: string; points: string[] }[];
}

function plan(host: SeamHost, seams: SeamState, globes: Tile[]): void {
  const world = host.world;
  const stats = seams.stats;
  const heightNormal = heightNormalOf(host);
  const mode = heightNormal === undefined ? "none" : String(heightNormal);
  // The watertight ones: decoded for it, with their heights.
  const tiles = globes.filter((t) => t.globe!.seam && t.globe!.heights);
  stats.seamPlainTiles = globes.length - tiles.length;
  const byAddress = new Map<string, Tile>();
  for (const t of tiles) {
    byAddress.set(seamAddress(t.globe!), t);
  }
  const heightsId = (address: string) =>
    idOf(byAddress.get(address)!.globe!.heights!);
  const transitioning = new Set<GlobeTile>();
  for (const t of tiles) {
    if (host.state.transitions.has(t)) {
      transitioning.add(t.globe!);
    }
  }
  // Every watertight tile's draws on the exact path: each plan, since a
  // tile reloaded between two plans has new draws (unchanged ones cost a
  // read of their flags).
  seams.exact.clear();
  for (const t of tiles) {
    for (const draw of t.placement!.draws) {
      world.setDrawSeamExact?.(draw, true);
    }
    seams.exact.add(t);
  }
  // The drawn sets: each view's, and each view's with its casters.
  let bits = 0;
  for (const t of globes) {
    bits |= t.viewMask | t.casterMask;
  }
  const sets: SetPlan[] = [];
  const skip = { border: 0, morph: 0, plain: 0, cover: 0 };
  const wanted = new Set<string>();
  const requests = new Map<string, StitchRequest>();
  for (let v = 0; v < 32; v++) {
    const bit = (1 << v) >>> 0;
    if ((bits & bit) === 0) {
      continue;
    }
    const inView = globes.filter((t) => (t.viewMask & bit) !== 0);
    const withCasters = globes.filter(
      (t) => ((t.viewMask | t.casterMask) & bit) !== 0,
    );
    const runs: [Tile[], "view" | "caster"][] = [[inView, "view"]];
    if (withCasters.length !== inView.length) {
      runs.push([withCasters, "caster"]);
    }
    for (const [set, kind] of runs) {
      if (set.length === 0) {
        continue;
      }
      const planned = planSeams(
        set.map((t) => t.globe!),
        transitioning,
      );
      skip.border += planned.skipped.border;
      skip.morph += planned.skipped.morph;
      skip.plain += planned.skipped.plain;
      skip.cover += planned.skipped.cover;
      const setPlan: SetPlan = { bit, kind, tiles: set, edges: [] };
      for (const edge of planned.edges) {
        const all = [edge.tile, ...edge.neighbors];
        const key = `${edge.key}@${all.map((g) => idOf(g.heights!)).join(".")}:${mode}`;
        wanted.add(key);
        const points = new Set(edgeEnds(edge.tile.rectangle, edge.edge));
        const facing = OPPOSITE[edge.edge]!;
        for (const n of edge.neighbors) {
          for (const p of edgeEnds(n.rectangle, facing)) {
            points.add(p);
          }
        }
        setPlan.edges.push({ plan: edge, key, points: [...points] });
        if (!seams.built.has(key) && !seams.pending.has(key)) {
          requests.set(key, edgeRequest(key, edge));
        }
      }
      sets.push(setPlan);
    }
  }
  stats.seamSets = sets.length;
  stats.seamSkipBorder = skip.border;
  stats.seamSkipMorph = skip.morph;
  stats.seamSkipPlain = skip.plain;
  stats.seamSkipCover = skip.cover;
  // Corners, edges closed, and the masks of what each set draws.
  const masks = new Map<string, { view: number; caster: number }>();
  const addMask = (key: string, s: SetPlan) => {
    const m = masks.get(key) ?? { view: 0, caster: 0 };
    if (s.kind === "view") {
      m.view = (m.view | s.bit) >>> 0;
    } else {
      m.caster = (m.caster | s.bit) >>> 0;
    }
    masks.set(key, m);
  };
  // Per tile and edge: whether every set that draws the tile closes it.
  const open = new Map<Tile, boolean[]>();
  let openCorners = 0;
  for (const s of sets) {
    // The stitches that end at each ground point.
    const atPoint = new Map<string, string[]>();
    for (const e of s.edges) {
      for (const p of e.points) {
        const list = atPoint.get(p) ?? [];
        list.push(e.key);
        atPoint.set(p, list);
      }
    }
    // A point is settled once every stitch ending there is built, and its
    // corner, if it needs one, is built or can't close (the set's border).
    const settled = new Set<string>();
    for (const [point, keys] of atPoint) {
      const replies = keys.map((k) => seams.built.get(k));
      if (replies.some((r) => r === undefined)) {
        continue;
      }
      const uses = new Map<string, { edge: PointEdge; n: number }>();
      for (const r of replies) {
        for (const edge of r!.points) {
          if (edge.point !== point) {
            continue;
          }
          const k = pointEdgeKey(edge);
          const u = uses.get(k);
          if (u) {
            u.n++;
          } else {
            uses.set(k, { edge, n: 1 });
          }
        }
      }
      const loose = [...uses.values()]
        .filter((u) => u.n === 1)
        .map((u) => u.edge);
      if (loose.length === 0) {
        settled.add(point);
        continue;
      }
      const cycle = cornerCycle(loose);
      if (!cycle) {
        openCorners++;
        settled.add(point);
        continue;
      }
      const key = cornerKey(point, cycle, heightsId, mode);
      wanted.add(key);
      const corner = seams.built.get(key);
      if (corner) {
        // A failed corner leaves its edges on their skirts.
        if (corner.ok) {
          addMask(key, s);
          settled.add(point);
        }
      } else if (!seams.pending.has(key)) {
        requests.set(
          key,
          cornerRequest(key, cycle, (t) => byAddress.get(t)!.globe!),
        );
      }
    }
    const closedHere = new Map<Tile, boolean[]>();
    const close = (g: GlobeTile, e: number) => {
      const t = byAddress.get(seamAddress(g))!;
      const c = closedHere.get(t) ?? [false, false, false, false];
      c[e] = true;
      closedHere.set(t, c);
    };
    for (const e of s.edges) {
      const reply = seams.built.get(e.key);
      if (!reply?.ok) {
        continue;
      }
      addMask(e.key, s);
      if (e.points.every((p) => settled.has(p))) {
        close(e.plan.tile, e.plan.edge);
        for (const n of e.plan.neighbors) {
          close(n, OPPOSITE[e.plan.edge]!);
        }
      }
    }
    for (const t of s.tiles) {
      if (!t.globe!.seam || !t.globe!.heights) {
        continue;
      }
      const closed = closedHere.get(t);
      const o = open.get(t) ?? [false, false, false, false];
      for (let e = 0; e < 4; e++) {
        if (!closed?.[e]) {
          o[e] = true;
        }
      }
      open.set(t, o);
    }
  }
  stats.seamOpenCorners = openCorners;
  // What no set wants any more goes; what they lack is asked for.
  for (const key of [...seams.built.keys()]) {
    if (!wanted.has(key)) {
      seams.built.delete(key);
    }
  }
  if (requests.size > 0) {
    post(host, seams, [...requests.values()], heightNormal);
  }
  stats.seamPending = seams.pending.size;
  // Skirts: away on the edges every set closes.
  stats.seamClosedEdges = stats.seamSkirtEdges = 0;
  for (const t of tiles) {
    const o = open.get(t) ?? [true, true, true, true];
    let off = 0;
    for (let e = 0; e < 4; e++) {
      if (o[e]) {
        stats.seamSkirtEdges++;
      } else {
        stats.seamClosedEdges++;
        off |= 1 << e;
      }
    }
    if (off !== 0 || seams.skirted.has(t)) {
      for (const draw of t.placement!.draws) {
        world.setDrawSkirts?.(draw, off, t.globe!.seam!.skirt ?? 0);
      }
    }
    if (off !== 0) {
      seams.skirted.add(t);
    } else {
      seams.skirted.delete(t);
    }
  }
  for (const t of [...seams.skirted]) {
    if (!t.placement) {
      seams.skirted.delete(t);
    }
  }
  setDraws(host, seams, masks, byAddress, heightNormal);
}

/** A corner patch's key: its point, its cycle's vertices and their heights. */
function cornerKey(
  point: string,
  cycle: readonly StitchVertex[],
  heightsId: (address: string) => number,
  mode: string,
): string {
  const vertices = cycle.map(([t, i]) => `${t}#${i}@${heightsId(t)}`);
  return `corner:${point}:${vertices.join(",")}:${mode}`;
}

/** Takes a stitch job's stitches in, and plans again on the next tick. */
function receive(seams: SeamState, result: StitchJobResult): void {
  const start = performance.now();
  seams.stats.seamWorkerMs += result.ms;
  for (const reply of result.replies) {
    seams.pending.delete(reply.key);
    if (seams.destroyed) {
      continue;
    }
    seams.built.set(reply.key, reply);
    if (reply.key.startsWith("corner:")) {
      seams.stats.seamCorners++;
    } else {
      seams.stats.seamBuilds++;
    }
  }
  seams.dirty = !seams.destroyed;
  seams.stats.seamCpuMs += performance.now() - start;
}

/** Asks the workers for stitches; without workers, builds them here. */
function post(
  host: SeamHost,
  seams: SeamState,
  requests: StitchRequest[],
  heightNormal: true | "profile" | undefined,
): void {
  const payload: StitchPayload = {
    requests,
    ...(heightNormal ? { heightNormal } : {}),
  };
  seams.stats.seamJobs++;
  const jobs = host.state.source?.jobs;
  if (!jobs) {
    receive(seams, runStitchJob(payload));
    return;
  }
  for (const r of requests) {
    seams.pending.add(r.key);
  }
  const job = jobs.submit<StitchJobResult, void>({
    type: TERRAIN_STITCH_JOB,
    payload: payload as unknown as Record<string, unknown>,
    transfer: (p) => stitchPayloadTransfer(p as unknown as StitchPayload),
    apply: (result) => receive(seams, result),
  });
  job.promise.catch(() => {
    // Canceled or failed: the edges keep their skirts, and the next plan
    // asks again.
    for (const r of requests) {
      seams.pending.delete(r.key);
    }
    seams.dirty = !seams.destroyed;
  });
}

/** Pieces of one holder for one set of views and casters. */
interface Group {
  holder: Tile;
  view: number;
  caster: number;
  members: string[];
  pieces: StitchReply["pieces"];
}

function setDraws(
  host: SeamHost,
  seams: SeamState,
  masks: ReadonlyMap<string, { view: number; caster: number }>,
  byAddress: ReadonlyMap<string, Tile>,
  heightNormal: true | "profile" | undefined,
): void {
  const world = host.world;
  const stats = seams.stats;
  const groups = new Map<string, Group>();
  for (const [key, m] of masks) {
    const reply = seams.built.get(key);
    if (!reply) {
      continue;
    }
    reply.pieces.forEach((piece, k) => {
      const holder = byAddress.get(piece.holder);
      if (!holder?.placement) {
        return;
      }
      const groupKey = `${idOf(holder)}|${m.view}|${m.caster}`;
      let g = groups.get(groupKey);
      if (!g) {
        g = { holder, view: m.view, caster: m.caster, members: [], pieces: [] };
        groups.set(groupKey, g);
      }
      g.members.push(`${key}#${k}`);
      g.pieces.push(piece);
    });
  }
  const wanted = new Map<string, Group>();
  for (const [groupKey, g] of groups) {
    wanted.set(`${groupKey}#${[...g.members].sort().join(";")}`, g);
  }
  for (const [key, s] of seams.draws) {
    if (!wanted.has(key)) {
      removeDraw(world, s);
      seams.draws.delete(key);
    }
  }
  for (const [key, g] of wanted) {
    if (!seams.draws.has(key)) {
      seams.draws.set(key, addDraw(host, g, heightNormal));
    }
  }
  stats.seamDraws = stats.seamTriangles = stats.seamBytes = 0;
  for (const s of seams.draws.values()) {
    stats.seamDraws += s.draw ? 1 : 0;
    stats.seamTriangles += s.triangles;
    stats.seamBytes += s.bytes;
  }
  stats.seamBytesPeak = Math.max(stats.seamBytesPeak, stats.seamBytes);
}

/** A group's pieces as one mesh: each piece's vertices appended, its indices moved past the earlier ones. */
function groupMesh(
  g: Group,
  heightNormal: true | "profile" | undefined,
): MeshData {
  let vertices = 0;
  let indexCount = 0;
  for (const p of g.pieces) {
    vertices += p.positions.length / 3;
    indexCount += p.indices.length;
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const width = heightNormal === "profile" ? 4 : 3;
  const extra = heightNormal ? new Float32Array(vertices * width) : undefined;
  const indices = new Uint32Array(indexCount);
  let v = 0;
  let i = 0;
  for (const p of g.pieces) {
    positions.set(p.positions, v * 3);
    normals.set(p.normals, v * 3);
    uvs.set(p.uvs, v * 2);
    if (extra && p.extra) {
      extra.set(p.extra, v * width);
    }
    for (let k = 0; k < p.indices.length; k++) {
      indices[i + k] = p.indices[k]! + v;
    }
    v += p.positions.length / 3;
    i += p.indices.length;
  }
  return {
    positions,
    normals,
    uvs,
    indices,
    ...(extra && heightNormal
      ? {
          attributes: {
            [stitchAttribute(heightNormal)]: { data: extra, components: width },
          },
        }
      : {}),
  };
}

function addDraw(
  host: SeamHost,
  g: Group,
  heightNormal: true | "profile" | undefined,
): StitchDraw {
  const world = host.world;
  const mesh = groupMesh(g, heightNormal);
  const entry: StitchDraw = {
    holder: g.holder,
    view: g.view,
    caster: g.caster,
    bytes:
      (mesh.positions.length / 3) * STITCH_VERTEX_BYTES +
      mesh.indices.byteLength,
    triangles: mesh.indices.length / 3,
  };
  const lead = g.holder.placement?.draws[0];
  if (!lead || mesh.indices.length === 0) {
    return entry;
  }
  const handle = world.addMesh(mesh);
  const material = world.drawMaterial(lead);
  const center = g.holder.globe!.seam!.center;
  const options: DrawOptions = {
    mesh: handle,
    origin: Float64Array.from(center),
    ...(host.state.transform ? { parent: host.state.transform } : {}),
    ...(material !== undefined ? { material } : {}),
    // A stitch may lie either way up across its seam.
    doubleSided: true,
    viewMask: 0,
  };
  const draw = world.addDraw(options);
  const info = heightNormalInfo({ meshes: [mesh] });
  if (info) {
    world.setDrawHeightNormal?.(draw, info);
  }
  world.setDrawSeamExact?.(draw, true);
  world.followDraw?.(draw, lead, { view: g.view, caster: g.caster });
  entry.mesh = handle;
  entry.draw = draw;
  return entry;
}

function removeDraw(world: DrawSink, s: StitchDraw): void {
  if (s.draw) {
    world.removeDraw(s.draw);
  }
  if (s.mesh) {
    world.removeMesh(s.mesh);
  }
}
