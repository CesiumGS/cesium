import { describe, expect, it } from "vitest";
import {
  edgesData,
  facesData,
  meshBytes,
  splitFor,
} from "../examples/mesh-editing/buffers.ts";
import { Baseline, DragCost, median } from "../examples/mesh-editing/cost.ts";
import { Drag, grabPoint } from "../examples/mesh-editing/drag.ts";
import { barMatrix } from "../examples/mesh-editing/highlights.ts";
import { hitTest, raycast, visible } from "../examples/mesh-editing/hits.ts";
import {
  History,
  commitDrag,
  nudge,
  reset,
} from "../examples/mesh-editing/history.ts";
import {
  MIN_EDGE,
  elementNormal,
  elementVertices,
  faceCenter,
  faceNormal,
  makeBox,
  makeCylinder,
  makePlate,
  topologyOf,
  vertexAt,
  vertexCount,
  type EditMesh,
  type V3,
} from "../examples/mesh-editing/mesh.ts";
import { project, type Rig } from "../examples/csg/viewMath.ts";

/** A camera at `eye` looking along `forward`, 800 × 600 pixels, 60° up and down. */
function rigAt(eye: V3, forward: V3, up: V3): Rig {
  const right: V3 = [
    forward[1] * up[2] - forward[2] * up[1],
    forward[2] * up[0] - forward[0] * up[2],
    forward[0] * up[1] - forward[1] * up[0],
  ];
  const tanY = Math.tan(Math.PI / 6);
  return {
    eye,
    forward,
    right,
    up,
    tanX: (tanY * 800) / 600,
    tanY,
    width: 800,
    height: 600,
  };
}

/** The plate seen from straight above, north up. */
const above = () => rigAt([0, 0, 10], [0, 0, -1], [0, 1, 0]);

/** The vertex at a point. */
const vertexNear = (mesh: EditMesh, p: V3) =>
  [...Array(vertexCount(mesh)).keys()].find((v) => {
    const q = vertexAt(mesh, v);
    return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-9;
  })!;
/** The plate's grid point (i, j): 0.25 m apart from (−2, −2), 0.75 m up. */
const grid = (mesh: EditMesh, i: number, j: number) =>
  vertexNear(mesh, [-2 + 0.25 * i, -2 + 0.25 * j, 0.75]);

const pixelOf = (rig: Rig, p: V3) => {
  const q = project(rig, p)!;
  return [q.x, q.y] as const;
};

describe("the mesh editing sample's mesh", () => {
  it("makes closed meshes whose counts satisfy Euler's formula", () => {
    for (const [mesh, v, e, f] of [
      [makeBox(), 98, 192, 96],
      [makeCylinder(), 72, 120, 50],
    ] as const) {
      const t = topologyOf(mesh);
      expect([vertexCount(mesh), t.edges.length, mesh.faces.length]).toEqual([
        v,
        e,
        f,
      ]);
      expect(v - e + f).toBe(2);
      // Closed: every edge borders two faces.
      expect(t.edgeFaces.every((faces) => faces.length === 2)).toBe(true);
    }
  });

  it("makes an open plate, its border edges bordering one face", () => {
    const mesh = makePlate();
    const t = topologyOf(mesh);
    expect([vertexCount(mesh), t.edges.length, mesh.faces.length]).toEqual([
      289, 544, 256,
    ]);
    expect(t.edgeFaces.filter((faces) => faces.length === 1)).toHaveLength(64);
  });

  it("winds every face counterclockwise from outside", () => {
    for (const [mesh, center] of [
      [makeBox(), [0, 0, 1]],
      [makeCylinder(), [0, 0, 1]],
    ] as const) {
      mesh.faces.forEach((_, f) => {
        const n = faceNormal(mesh, f);
        const c = faceCenter(mesh, f);
        const out =
          n[0] * (c[0] - center[0]) +
          n[1] * (c[1] - center[1]) +
          n[2] * (c[2] - center[2]);
        expect(out).toBeGreaterThan(0);
      });
    }
  });

  it("gives an element its vertices and a mean normal", () => {
    const mesh = makeBox();
    const t = topologyOf(mesh);
    // The top corner at +x, +y: three faces meet there.
    const corner = vertexNear(mesh, [1, 1, 2]);
    const n = elementNormal(mesh, t, { kind: "vertex", index: corner });
    for (const c of n) {
      expect(c).toBeCloseTo(1 / Math.sqrt(3), 9);
    }
    expect(elementVertices(mesh, t, { kind: "edge", index: 0 })).toEqual([
      ...t.edges[0]!,
    ]);
    expect(elementVertices(mesh, t, { kind: "face", index: 5 })).toEqual([
      ...mesh.faces[5]!,
    ]);
  });
});

describe("the mesh editing sample's buffers", () => {
  it("draws each face flat, as a fan, with the face as its feature", () => {
    const mesh = makeBox();
    const data = facesData(mesh);
    expect(data.positions.length).toBe(96 * 4 * 3);
    expect(data.indices.length).toBe(96 * 2 * 3);
    expect(data.featureCount).toBe(96);
    expect(data.featureIds![4 * 7]).toBe(7);
    expect(meshBytes(data)).toBe(96 * 4 * (12 + 12 + 4) + 96 * 2 * 3 * 4);
    // A subset keeps the faces' own feature IDs.
    const some = facesData(mesh, [3, 50]);
    expect([...some.featureIds!]).toEqual([3, 3, 3, 3, 50, 50, 50, 50]);
  });

  it("gives every corner its face's unit normal", () => {
    const mesh = makeBox();
    const data = facesData(mesh);
    let c = 0;
    mesh.faces.forEach((face, f) => {
      const n = faceNormal(mesh, f);
      expect(Math.hypot(...n)).toBeCloseTo(1, 9);
      for (let i = 0; i < face.length; i++, c++) {
        for (let k = 0; k < 3; k++) {
          expect(data.normals![c * 3 + k]).toBeCloseTo(n[k]!, 6);
        }
      }
    });
    // The +x side's faces come first, facing east.
    expect([...data.normals!.subarray(0, 3)]).toEqual([1, 0, 0]);
  });

  it("puts each edge's line on its two vertices", () => {
    const mesh = makeCylinder();
    const t = topologyOf(mesh);
    const data = edgesData(mesh, t, [7, 30, 119]);
    [7, 30, 119].forEach((e, i) => {
      const [a, b] = t.edges[e]!;
      for (let k = 0; k < 3; k++) {
        expect(data.positions[i * 6 + k]).toBeCloseTo(vertexAt(mesh, a)[k]!, 6);
        expect(data.positions[i * 6 + 3 + k]).toBeCloseTo(
          vertexAt(mesh, b)[k]!,
          6,
        );
      }
    });
    expect([...data.indices]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("lifts a highlight along the face's normal", () => {
    const mesh = makePlate();
    const lifted = facesData(mesh, [0], 0.01);
    expect(lifted.positions[2]).toBeCloseTo(0.76, 6);
  });

  it("draws the edges as a line list", () => {
    const mesh = makeBox();
    const t = topologyOf(mesh);
    const data = edgesData(mesh, t);
    expect(data.topology).toBe("line-list");
    expect(data.indices.length).toBe(192 * 2);
  });

  it("splits a drag into the faces and edges that touch it and the rest", () => {
    const mesh = makePlate();
    const t = topologyOf(mesh);
    // An inner vertex: four faces and four edges meet there.
    const inner = grid(mesh, 8, 8);
    const split = splitFor(mesh, t, [inner]);
    expect(split.liveFaces).toHaveLength(4);
    expect(split.liveEdges).toHaveLength(4);
    expect(split.liveFaces.length + split.staticFaces.length).toBe(256);
    expect(split.liveEdges.length + split.staticEdges.length).toBe(544);
    for (const f of split.liveFaces) {
      expect(mesh.faces[f]).toContain(inner);
    }
    expect(split.staticFaces.some((f) => mesh.faces[f]!.includes(inner))).toBe(
      false,
    );
  });
});

describe("the mesh editing sample's hit tests", () => {
  it("finds the face under a pixel", () => {
    const mesh = makePlate();
    const rig = above();
    const f = 16 * 3 + 5;
    const [x, y] = pixelOf(rig, faceCenter(mesh, f));
    const t = topologyOf(mesh);
    expect(hitTest(mesh, t, rig, x, y, "face")).toEqual({
      kind: "face",
      index: f,
    });
    expect(
      raycast(mesh, { origin: [0, 0, 10], direction: [0, 0, 1] }),
    ).toBeUndefined();
  });

  it("misses past a face's edge", () => {
    const mesh = makePlate();
    // Just past the plate's east edge, and just inside it.
    expect(
      raycast(mesh, { origin: [2.05, 0.1, 10], direction: [0, 0, -1] }),
    ).toBeUndefined();
    expect(
      raycast(mesh, { origin: [1.95, 0.1, 10], direction: [0, 0, -1] })?.t,
    ).toBeCloseTo(9.25, 9);
  });

  it("finds the nearest vertex and edge within a few pixels", () => {
    const mesh = makePlate();
    const t = topologyOf(mesh);
    const rig = above();
    const v = grid(mesh, 6, 4);
    const [x, y] = pixelOf(rig, vertexAt(mesh, v));
    expect(hitTest(mesh, t, rig, x + 3, y - 2, "vertex")).toEqual({
      kind: "vertex",
      index: v,
    });
    // Halfway along the edge from v to its east neighbor.
    const east = grid(mesh, 7, 4);
    const [x2, y2] = pixelOf(rig, vertexAt(mesh, east));
    const hit = hitTest(mesh, t, rig, (x + x2) / 2, (y + y2) / 2 + 2, "edge");
    expect(t.edges[hit!.index]).toEqual([Math.min(v, east), Math.max(v, east)]);
    // Off the plate: nothing.
    expect(hitTest(mesh, t, rig, 5, 5, "vertex")).toBeUndefined();
    expect(hitTest(mesh, t, rig, 5, 5, "edge")).toBeUndefined();
  });

  it("skips a degenerate edge: no hit and no bar", () => {
    const mesh = makePlate();
    const t = topologyOf(mesh);
    const rig = above();
    // Edge 0's first vertex dragged onto its second: the edge has no length.
    // Every edge through that point is as near the pointer, and edge 0 comes
    // first among them, so only skipping it keeps it from being offered.
    const flat = 0;
    const [a, b] = t.edges[flat]!;
    mesh.positions.set(vertexAt(mesh, b), a * 3);
    const [x, y] = pixelOf(rig, vertexAt(mesh, b));
    const hit = hitTest(mesh, t, rig, x, y, "edge");
    expect(hit?.index).not.toBe(flat);
    const [p, q] = t.edges[hit!.index]!;
    expect(
      Math.hypot(...vertexAt(mesh, p).map((c, k) => c - vertexAt(mesh, q)[k]!)),
    ).toBeGreaterThan(MIN_EDGE);
    expect(
      barMatrix(vertexAt(mesh, a), vertexAt(mesh, b), 0.01),
    ).toBeUndefined();
    const bar = barMatrix([0, 0, 0], [0.25, 0, 0], 0.01)!;
    expect(bar.every(Number.isFinite)).toBe(true);
    expect(bar.slice(0, 3)).toEqual([0.25, 0, 0]);
    expect(bar.slice(12, 15)).toEqual([0.125, 0, 0]);
  });

  it("doesn't offer a vertex the mesh hides", () => {
    const mesh = makeBox();
    const t = topologyOf(mesh);
    // From the east, the west side's middle vertex is behind the box, on the same pixel as the east side's.
    const rig = rigAt([10, 0, 1], [-1, 0, 0], [0, 0, 1]);
    const east = vertexNear(mesh, [1, 0, 1]);
    const west = vertexNear(mesh, [-1, 0, 1]);
    expect(visible(mesh, rig, vertexAt(mesh, east))).toBe(true);
    expect(visible(mesh, rig, vertexAt(mesh, west))).toBe(false);
    const [x, y] = pixelOf(rig, vertexAt(mesh, west));
    expect(hitTest(mesh, t, rig, x, y, "vertex")).toEqual({
      kind: "vertex",
      index: east,
    });
  });
});

describe("the mesh editing sample's drags", () => {
  it("takes hold of a face where the pointer meets it, not at its center", () => {
    const mesh = makePlate();
    const t = topologyOf(mesh);
    const rig = above();
    const f = 16 * 9 + 6;
    const c = faceCenter(mesh, f);
    const p: V3 = [c[0] + 0.08, c[1] - 0.05, c[2]];
    const [x, y] = pixelOf(rig, p);
    const grab = grabPoint(mesh, t, rig, { kind: "face", index: f }, x, y);
    for (let k = 0; k < 3; k++) {
      expect(grab[k]).toBeCloseTo(p[k]!, 6);
    }
    // A vertex or an edge is taken at its middle.
    const e = grabPoint(mesh, t, rig, { kind: "edge", index: 0 }, x, y);
    const [a, b] = t.edges[0]!;
    expect(e[0]).toBeCloseTo(
      (vertexAt(mesh, a)[0] + vertexAt(mesh, b)[0]) / 2,
      9,
    );
  });

  it("holds still along a normal the pointer's ray runs nearly along", () => {
    const mesh = makePlate();
    const rig = above();
    // 1 m off the view's middle from 9.25 m up: about 6° from the plate's normal.
    const v = grid(mesh, 12, 8);
    const start = vertexAt(mesh, v);
    const [x, y] = pixelOf(rig, start);
    const drag = new Drag([v], mesh, start, [0, 0, 1], x, y, 12);
    expect(drag.offsetAt(rig, x, y - 5, "normal")).toBeUndefined();
    expect(drag.offsetAt(rig, x, y + 40, "normal")).toBeUndefined();
    // In the plane facing the camera it still moves.
    expect(drag.offsetAt(rig, x, y - 5, "screen")).toBeDefined();
  });

  it("never goes further than its limit, seen obliquely", () => {
    const mesh = makePlate();
    const v = grid(mesh, 8, 8);
    const start = vertexAt(mesh, v);
    // 45° down onto the plate from the south.
    const s = Math.SQRT1_2;
    const rig = rigAt([0, -6, 6.75], [0, s, -s], [0, s, s]);
    const [x, y] = pixelOf(rig, start);
    const free = new Drag([v], mesh, start, [0, 0, 1], x, y);
    const held = new Drag([v], mesh, start, [0, 0, 1], x, y, 0.2);
    // A small move is the same either way.
    const near = held.offsetAt(rig, x, y - 4, "normal")!;
    expect(near[2]).toBeGreaterThan(0);
    expect(near[2]).toBeLessThan(0.2);
    expect(near[2]).toBeCloseTo(free.offsetAt(rig, x, y - 4, "normal")![2], 9);
    // A long one stops at the limit, along the normal.
    expect(
      Math.hypot(...free.offsetAt(rig, x, y - 150, "normal")!),
    ).toBeGreaterThan(0.2);
    const far = held.offsetAt(rig, x, y - 150, "normal")!;
    expect(Math.hypot(...far)).toBeCloseTo(0.2, 9);
    expect(far[2]).toBeCloseTo(0.2, 9);
    expect(
      Math.hypot(...held.offsetAt(rig, x + 300, y - 200, "screen")!),
    ).toBeCloseTo(0.2, 9);
  });

  it("moves in the plane facing the camera", () => {
    const mesh = makePlate();
    const rig = above();
    const v = grid(mesh, 8, 8);
    const start = vertexAt(mesh, v);
    const [x, y] = pixelOf(rig, start);
    const drag = new Drag([v], mesh, start, [0, 0, 1], x, y);
    // 10 m away with 60° up and down, 600 px tall: a meter is 600 / (2 tan 30° · 9.25) pixels.
    const ppm = 600 / (2 * Math.tan(Math.PI / 6) * (10 - 0.75));
    const offset = drag.offsetAt(rig, x + ppm, y, "screen")!;
    expect(offset[0]).toBeCloseTo(1, 6);
    expect(offset[1]).toBeCloseTo(0, 6);
    expect(offset[2]).toBeCloseTo(0, 6);
    drag.apply(mesh, offset);
    expect(vertexAt(mesh, v)[0]).toBeCloseTo(start[0] + 1, 6);
    expect([...drag.start]).toEqual(start);
  });

  it("moves along the normal with the pointer's ray, solved from the start", () => {
    const mesh = makePlate();
    // From the south, level with the plate: up on screen is up the normal.
    const rig = rigAt([0, -10, 0.75], [0, 1, 0], [0, 0, 1]);
    const v = grid(mesh, 8, 8);
    const start = vertexAt(mesh, v);
    const [x, y] = pixelOf(rig, start);
    const drag = new Drag([v], mesh, start, [0, 0, 1], x, y);
    const [, yUp] = pixelOf(rig, [start[0], start[1], start[2] + 0.5]);
    const offset = drag.offsetAt(rig, x, yUp, "normal")!;
    expect(offset[0]).toBeCloseTo(0, 9);
    expect(offset[1]).toBeCloseTo(0, 9);
    expect(offset[2]).toBeCloseTo(0.5, 6);
    // Back at the start pixel: no offset, whatever came between.
    expect(drag.offsetAt(rig, x, y, "normal")![2]).toBeCloseTo(0, 9);
    // Taken hold of 8 px above the point: the offset counts from the press, not from the point.
    const above = new Drag([v], mesh, start, [0, 0, 1], x, y - 8);
    expect(above.offsetAt(rig, x, y - 8, "normal")![2]).toBeCloseTo(0, 9);
    const [, yUp2] = pixelOf(rig, [start[0], start[1], start[2] + 0.75]);
    expect(above.offsetAt(rig, x, yUp2, "normal")![2]).toBeCloseTo(
      0.75 - drag.offsetAt(rig, x, y - 8, "normal")![2],
      6,
    );
  });
});

describe("the mesh editing sample's undo", () => {
  const moved = (mesh: EditMesh, v: number, dz: number) => {
    const before = mesh.positions.slice(v * 3, v * 3 + 3);
    mesh.positions[v * 3 + 2] = mesh.positions[v * 3 + 2]! + dz;
    return {
      label: `Move vertex ${v}`,
      vertices: [v],
      before,
      after: mesh.positions.slice(v * 3, v * 3 + 3),
    };
  };

  it("undoes and redoes moves, and a new move drops the redo", () => {
    const mesh = makePlate();
    const original = mesh.positions.slice();
    const history = new History();
    expect(history.push(moved(mesh, 3, 0.5))).toBe(true);
    expect(history.push(moved(mesh, 3, 0.25))).toBe(true);
    expect(vertexAt(mesh, 3)[2]).toBeCloseTo(1.5, 9);
    history.undo(mesh);
    expect(vertexAt(mesh, 3)[2]).toBeCloseTo(1.25, 9);
    history.undo(mesh);
    expect([...mesh.positions]).toEqual([...original]);
    expect(history.canUndo).toBe(false);
    history.redo(mesh);
    expect(vertexAt(mesh, 3)[2]).toBeCloseTo(1.25, 9);
    expect(history.push(moved(mesh, 9, 1))).toBe(true);
    expect(history.canRedo).toBe(false);
    expect(history.nextUndo?.label).toBe("Move vertex 9");
  });

  it("records one step per drag, from where it started to where it ended", () => {
    const mesh = makePlate();
    const history = new History();
    const t = topologyOf(mesh);
    const face = { kind: "face" as const, index: 40 };
    const vertices = elementVertices(mesh, t, face);
    const before = Float64Array.from(
      vertices.flatMap((v) => vertexAt(mesh, v)),
    );
    const drag = new Drag(vertices, mesh, [0, 0, 0], [0, 0, 1], 0, 0);
    drag.apply(mesh, [0.1, 0, 0.3]);
    expect(commitDrag(history, mesh, drag, "Move face 40")).toBe(true);
    expect(history.size).toBe(1);
    expect([...history.nextUndo!.before]).toEqual([...before]);
    expect([...history.nextUndo!.after]).toEqual(
      vertices.flatMap((v) => vertexAt(mesh, v)),
    );
    expect(history.nextUndo!.after[2]).toBeCloseTo(before[2]! + 0.3, 9);
    history.undo(mesh);
    expect(vertices.flatMap((v) => vertexAt(mesh, v))).toEqual([...before]);
    // A drag that ends where it started records nothing.
    const still = new Drag(vertices, mesh, [0, 0, 0], [0, 0, 1], 0, 0);
    still.apply(mesh, [0, 0, 0]);
    expect(commitDrag(history, mesh, still, "Move face 40")).toBe(false);
    expect(history.size).toBe(0);
    expect(history.canRedo).toBe(true);
  });

  it("records a nudge and a reset as one step each", () => {
    const mesh = makePlate();
    const original = mesh.positions.slice();
    const history = new History();
    expect(nudge(history, mesh, [3, 4], [0, 0, 0.1], "Nudge edge up")).toBe(
      true,
    );
    expect(history.size).toBe(1);
    expect(vertexAt(mesh, 3)[2]).toBeCloseTo(0.85, 9);
    expect(vertexAt(mesh, 4)[2]).toBeCloseTo(0.85, 9);
    expect(nudge(history, mesh, [3], [0, 0, 0], "Nudge vertex 3 nowhere")).toBe(
      false,
    );
    expect(history.size).toBe(1);
    expect(reset(history, mesh, original)).toBe(true);
    expect([...mesh.positions]).toEqual([...original]);
    expect(history.size).toBe(2);
    expect(history.nextUndo!.vertices).toHaveLength(289);
    // Nothing left to reset: no step.
    expect(reset(history, mesh, original)).toBe(false);
    expect(history.size).toBe(2);
    // Undoing the reset brings the nudge back; undoing that, the mesh as made.
    history.undo(mesh);
    expect(vertexAt(mesh, 3)[2]).toBeCloseTo(0.85, 9);
    history.undo(mesh);
    expect([...mesh.positions]).toEqual([...original]);
  });

  it("keeps no step that moved nothing", () => {
    const mesh = makePlate();
    const history = new History();
    expect(history.push(moved(mesh, 3, 0))).toBe(false);
    expect(history.canUndo).toBe(false);
  });
});

describe("the mesh editing sample's cost", () => {
  const work = {
    uploadCalls: 3,
    uploadBytes: 4096,
    copyCalls: 2,
    copyBytes: 9000,
    createdCount: 0,
    createdBytes: 0,
  };

  it("takes a sample only for a tick that rendered an edit", () => {
    const cost = new DragCost("split", "Move vertex 1");
    expect(cost.afterTick({ rendered: true, tick: 1, cpuMs: 1, work })).toBe(
      false,
    );
    cost.edit(2, 1000, 0.2);
    expect(cost.afterTick({ rendered: false, tick: 2, cpuMs: 1, work })).toBe(
      false,
    );
    expect(cost.afterTick({ rendered: true, tick: 3, cpuMs: 1.5, work })).toBe(
      true,
    );
    expect(cost.samples).toHaveLength(1);
    expect(cost.samples[0]).toMatchObject({
      tick: 3,
      meshes: 2,
      pageBytes: 1000,
    });
  });

  it("keeps GPU times of edit ticks only, once each, and says can't tell without them", () => {
    const cost = new DragCost("whole", "Move face 2");
    cost.edit(3, 5000, 0.4);
    cost.afterTick({ rendered: true, tick: 7, cpuMs: 2, work: undefined });
    const rows = () => Object.fromEntries(cost.rows().map(([k, v]) => [k, v]));
    expect(rows()["GPU time"]).toBe("can't tell");
    expect(rows()["Engine's buffer writes"]).toBe("can't tell");
    expect(cost.gpu({ samples: 1, tick: 6, ms: 1 })).toBe(false);
    expect(cost.gpu({ samples: 2, tick: 7, ms: 1.25 })).toBe(true);
    expect(cost.gpu({ samples: 2, tick: 7, ms: 1.25 })).toBe(false);
    expect(cost.gpu({ samples: 3, tick: 7, ms: NaN })).toBe(false);
    expect(rows()["GPU time"]).toBe("1.25 ms");
    expect(rows()["Geometry per tick"]).toBe("4.9 KiB in 3 meshes");
  });

  it("reads a drag against ticks without an edit", () => {
    const baseline = new Baseline(2);
    const cost = new DragCost("split", "Move vertex 1");
    cost.edit(2, 672, 0.2);
    cost.afterTick({ rendered: true, tick: 4, cpuMs: 0.7, work });
    const before = Object.fromEntries(
      cost.rows(baseline).map(([k, , b]) => [k, b]),
    );
    expect(before["Ticks drawn"]).toBe("none yet");
    baseline.add(1, 0.4, { ...work, uploadCalls: 9 });
    baseline.add(2, 0.5, { ...work, uploadCalls: 1 });
    baseline.add(3, 0.6, { ...work, uploadCalls: 5 });
    expect(baseline.gpu({ samples: 1, tick: 1, ms: 2 })).toBe(false);
    expect(baseline.gpu({ samples: 2, tick: 3, ms: 2 })).toBe(true);
    const rows = Object.fromEntries(
      cost.rows(baseline).map(([k, d, b]) => [k, [d, b]]),
    );
    // The oldest of the three fell out: the median of 1 and 5 writes is 1.
    expect(rows["Ticks drawn"]).toEqual(["1", "2"]);
    expect(rows["Engine's buffer writes"]).toEqual([
      "3 writes, 4.0 KiB",
      "1 write, 4.0 KiB",
    ]);
    expect(rows["Engine render, main thread"]).toEqual(["0.70 ms", "0.50 ms"]);
    expect(rows["GPU time"]).toEqual(["can't tell", "2.00 ms"]);
    expect(rows["Geometry per tick"]).toEqual(["672 B in 2 meshes", "none"]);
  });

  it("keeps a bounded window of a long drag's ticks, and counts them all", () => {
    const cost = new DragCost("split", "Move vertex 1", 2);
    for (let tick = 1; tick <= 3; tick++) {
      cost.edit(2, 100 * tick, 0.1);
      cost.afterTick({ rendered: true, tick, cpuMs: tick, work });
      cost.gpu({ samples: tick, tick, ms: tick });
    }
    expect(cost.samples.map((s) => s.tick)).toEqual([2, 3]);
    expect(cost.gpuMs).toEqual([2, 3]);
    expect(cost.ticks).toBe(3);
    expect(
      Object.fromEntries(cost.rows().map(([k, v]) => [k, v]))["Ticks drawn"],
    ).toBe("3");
  });

  it("summarizes with the median", () => {
    expect(median([])).toBeNaN();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2);
  });
});
