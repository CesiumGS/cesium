// CS-577: the subdivision spike's TypeScript route (spikes/subdivision),
// checked against what is exact about the Catmull-Clark limit surface, and
// against OpenSubdiv's own patches when a WebAssembly build is given
// (OPENSUBDIV_WASM_DIR, made by spikes/subdivision/osd/build.sh).
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  catmarkToBezier,
  tangentScale,
} from "../spikes/subdivision/catmark.ts";
import {
  box,
  geodesic,
  sheet,
  torus,
  type ControlMesh,
} from "../spikes/subdivision/models.ts";
import { convert, loadOpenSubdiv } from "../spikes/subdivision/opensubdiv.ts";
import {
  cageLimits,
  compare,
  evaluatePatches,
  makeSamples,
  patchIndex,
  type Samples,
} from "../spikes/subdivision/patches.ts";

function evaluate(mesh: ControlMesh, level: number, samples: Samples) {
  const { patches, stats } = catmarkToBezier(mesh, level);
  const out = new Float64Array(samples.faces.length * 9);
  const missed = evaluatePatches(
    patches,
    patchIndex(patches, mesh.indices.length / 4),
    samples,
    out,
  );
  return { patches, stats, out, missed };
}

/** (u, v) at t along a face's edge i, from corner i to corner i + 1. */
const onEdge = (i: number, t: number): [number, number] =>
  [
    [t, 0],
    [1, t],
    [1 - t, 1],
    [0, 1 - t],
  ][i] as [number, number];

/** The largest gap between the two faces on each interior edge, at points along it. */
function seamGap(mesh: ControlMesh, level: number): number {
  const half = new Map<string, number>();
  for (let h = 0; h < mesh.indices.length; h++) {
    half.set(`${mesh.indices[h]},${mesh.indices[(h & ~3) | ((h + 1) & 3)]}`, h);
  }
  const ts = [0.1, 0.37, 0.5, 0.81, 0.999];
  const f: number[] = [];
  const uv: number[] = [];
  for (let h = 0; h < mesh.indices.length; h++) {
    const a = mesh.indices[h]!;
    const b = mesh.indices[(h & ~3) | ((h + 1) & 3)]!;
    const t = half.get(`${b},${a}`);
    if (t === undefined) {
      continue;
    }
    for (const s of ts) {
      f.push(h >> 2, t >> 2);
      uv.push(...onEdge(h & 3, s), ...onEdge(t & 3, 1 - s));
    }
  }
  const samples: Samples = {
    faces: Int32Array.from(f),
    uv: Float64Array.from(uv),
    corner: new Uint8Array(f.length),
  };
  const { out, missed } = evaluate(mesh, level, samples);
  expect(missed).toBe(0);
  let gap = 0;
  for (let k = 0; k < f.length; k += 2) {
    gap = Math.max(
      gap,
      Math.hypot(
        out[k * 9]! - out[(k + 1) * 9]!,
        out[k * 9 + 1]! - out[(k + 1) * 9 + 1]!,
        out[k * 9 + 2]! - out[(k + 1) * 9 + 2]!,
      ),
    );
  }
  return gap;
}

describe("the subdivision spike's TypeScript route", () => {
  it("has Loop and Schaefer's tangent scale (OpenSubdiv's table at valences 3 to 5)", () => {
    expect(tangentScale(3)).toBeCloseTo(0.81281572906372312, 14);
    expect(tangentScale(4)).toBeCloseTo(0.5, 14);
    expect(tangentScale(5)).toBeCloseTo(0.36364406329142801, 14);
  });

  it("makes one exact patch per face of a regular cage, through the limit positions", () => {
    const mesh = torus(12, 8);
    const samples = makeSamples(mesh.indices.length / 4, 2);
    const { stats, out, missed } = evaluate(mesh, 4, samples);
    expect(missed).toBe(0);
    expect(stats.levels).toBe(0);
    expect(stats.regularPatches).toBe(96);
    expect(stats.capPatches).toBe(0);
    const limits = cageLimits(mesh);
    for (let k = 0; k < samples.faces.length; k++) {
      if (!samples.corner[k]) {
        continue;
      }
      const u = samples.uv[k * 2]!;
      const v = samples.uv[k * 2 + 1]!;
      const i = u === 0 ? (v === 0 ? 0 : 3) : v === 0 ? 1 : 2;
      const vertex = mesh.indices[samples.faces[k]! * 4 + i]!;
      for (let d = 0; d < 3; d++) {
        expect(out[k * 9 + d]).toBeCloseTo(limits[vertex * 3 + d]!, 13);
      }
    }
  });

  it("reproduces a flat sheet's affine map exactly, boundary and corners included", () => {
    // Uniform B-splines reproduce affine maps, and the phantom points keep
    // that at boundaries and sharp corners: P(face, u, v) is the grid point.
    const n = 5;
    const flat = sheet(n);
    const mesh: ControlMesh = {
      ...flat,
      positions: flat.positions.map((x, i) =>
        i % 3 === 2
          ? 0.5 * flat.positions[i - 2]! - 0.2 * flat.positions[i - 1]!
          : x,
      ),
    };
    const samples = makeSamples(n * n, 3);
    const { out, stats } = evaluate(mesh, 3, samples);
    expect(stats.capPatches).toBe(0);
    for (let k = 0; k < samples.faces.length; k++) {
      const face = samples.faces[k]!;
      const x = -1 + (2 * ((face % n) + samples.uv[k * 2]!)) / n;
      const y = -1 + (2 * (Math.floor(face / n) + samples.uv[k * 2 + 1]!)) / n;
      expect(out[k * 9]).toBeCloseTo(x, 12);
      expect(out[k * 9 + 1]).toBeCloseTo(y, 12);
      expect(out[k * 9 + 2]).toBeCloseTo(0.5 * x - 0.2 * y, 12);
    }
  });

  it("puts a cap's interior points at (n v + 2 (e₀ + e₁) + f) / (n + 5), from the cage alone", () => {
    // At level 0 every face of the cube is a cap and every corner has
    // valence n = 3, so each interior Bézier point has a closed form: the
    // corner v, its two neighbors in the face and the face's diagonal.
    const mesh = box(1);
    const { patches } = catmarkToBezier(mesh, 0);
    expect(patches.count).toBe(6);
    // Bézier slot of each corner's interior point (row · 4 + column).
    const interior = [5, 6, 10, 9];
    for (let k = 0; k < patches.count; k++) {
      const face = patches.params[k * 4]!;
      for (let i = 0; i < 4; i++) {
        const at = (j: number) => mesh.indices[face * 4 + ((i + j) & 3)]!;
        for (let d = 0; d < 3; d++) {
          const x = (v: number) => mesh.positions[v * 3 + d]!;
          const expected =
            (3 * x(at(0)) + 2 * (x(at(1)) + x(at(3))) + x(at(2))) / 8;
          expect(patches.points[k * 48 + interior[i]! * 3 + d]).toBeCloseTo(
            expected,
            13,
          );
        }
      }
    }
  });

  it("puts the end caps' corners at the exact limit positions, extraordinary vertices included", () => {
    for (const mesh of [box(1), geodesic(1)]) {
      for (const level of [0, 1, 3]) {
        const samples = makeSamples(mesh.indices.length / 4, 2);
        const { out } = evaluate(mesh, level, samples);
        const agreement = compare(out, out, samples, mesh);
        expect(agreement.maxCornerDistance).toBeLessThan(1e-13);
      }
    }
  });

  it("is watertight: the two faces on every edge meet, caps included", () => {
    for (const mesh of [box(1), geodesic(1), box(3)]) {
      for (const level of [0, 2]) {
        expect(seamGap(mesh, level)).toBeLessThan(1e-13);
      }
    }
  });

  it("isolates extraordinary vertices level by level: the cube at level 3", () => {
    // Every child of a cube face at level 1 holds a valence-3 corner; below
    // that, each extraordinary corner leaves 3 regular children per level,
    // and its last child takes an end cap.
    const { stats } = catmarkToBezier(box(1), 3);
    expect(stats.capPatches).toBe(24);
    expect(stats.regularPatches).toBe(24 * 3 * 2);
  });

  it("converges as the level rises: caps shrink toward the vertex", () => {
    // Near an extraordinary vertex an approximating cap converges slowly at
    // the same (u, v): about 1.8 times per level at valences 3, 5 and 6, as
    // OpenSubdiv's own B-spline caps do. Two levels must at least halve it.
    const mesh = geodesic(1);
    const samples = makeSamples(mesh.indices.length / 4);
    const fine = evaluate(mesh, 8, samples).out;
    const gaps = [1, 3, 5].map(
      (level) =>
        compare(evaluate(mesh, level, samples).out, fine, samples).maxDistance,
    );
    expect(gaps[1]!).toBeLessThan(gaps[0]! / 2);
    expect(gaps[2]!).toBeLessThan(gaps[1]! / 2);
  });

  it.skipIf(!process.env.OPENSUBDIV_WASM_DIR)(
    "agrees with OpenSubdiv's patches: the same count, and the same surface on regular faces",
    async () => {
      const base = pathToFileURL(`${process.env.OPENSUBDIV_WASM_DIR}/`).href;
      const osd = await loadOpenSubdiv(base, async (url) => {
        const bytes = await readFile(new URL(url));
        return bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        );
      });
      for (const mesh of [torus(12, 8), sheet(6), box(4), geodesic(2)]) {
        const samples = makeSamples(mesh.indices.length / 4, 3);
        const m = await osd.instance();
        const level = 3;
        const theirs = convert(m, mesh, level, 0);
        const ours = evaluate(mesh, level, samples);
        expect(ours.patches.count).toBe(theirs.patches.count);
        const out = new Float64Array(samples.faces.length * 9);
        expect(
          evaluatePatches(
            theirs.patches,
            patchIndex(theirs.patches, mesh.indices.length / 4),
            samples,
            out,
          ),
        ).toBe(0);
        // Away from the caps (which differ by design), the same surface.
        const caps = new Set<number>();
        for (let p = 0; p < ours.patches.count; p++) {
          if (ours.patches.caps![p]) {
            caps.add(ours.patches.params[p * 4]!);
          }
        }
        let worst = 0;
        for (let k = 0; k < samples.faces.length; k++) {
          if (caps.has(samples.faces[k]!)) {
            continue;
          }
          for (let d = 0; d < 3; d++) {
            worst = Math.max(
              worst,
              Math.abs(out[k * 9 + d]! - ours.out[k * 9 + d]!),
            );
          }
        }
        expect(worst, mesh.name).toBeLessThan(1e-12);
        theirs.free();
      }
    },
  );
});
