import * as m4 from "../math/mat4.ts";
import type { Vec3 } from "../math/vec3.ts";
import { MaterialFlags } from "../render/layout.ts";
import type { Engine } from "../scene/Engine.ts";
import type { World } from "../scene/World.ts";
import { contentAnchor } from "../scene/earthAnchor.ts";
import { addPointMesh, setPointAnchors } from "../scene/world/meshes.ts";
import { setPointCuller } from "../scene/world/points.ts";
import type {
  AnchorHandle,
  DrawHandle,
  PointMesh,
} from "../scene/world/types.ts";
import { StrokeCuller, type StrokeStyle } from "./StrokeCuller.ts";

/**
 * The flags of a stroke vertex's second property word (strokeCull.slang):
 * `last` ends a polyline, `cut` marks where a source cut the line at a
 * tile's edge (no cap or join there), and `neighbor` a vertex repeated on
 * each side of a split, which a join reads but which draws nothing itself.
 */
export const STROKE_FLAGS = Object.freeze({
  last: 1,
  cut: 2,
  neighbor: 4,
});

/** A polyline for a stroke set. */
export interface StrokeLine {
  /**
   * x, y, z per vertex, float64 meters in the set's anchor's coordinates
   * (Earth-fixed under the Earth's), within 100 km of the set's origin: the
   * set stores each as float32 meters from it.
   */
  readonly positions: ArrayLike<number>;
  /** The feature's row, which picks join (default: the line's index). */
  readonly row?: number;
  /** The source cut the line at its first vertex (a tile's edge): no cap there. */
  readonly cutStart?: boolean;
  /** The source cut the line at its last vertex: no cap there. */
  readonly cutEnd?: boolean;
}

export interface StrokeSetOptions {
  /** Vertices it holds, all its lines' together (their GPU memory is made up front). */
  capacity: number;
  /** The origin its vertices are stored from, float64, in `anchor`'s coordinates. */
  origin: Vec3;
  style?: StrokeStyle;
  anchor?: AnchorHandle;
  /** Culling radius around the origin (m; default 2,000 km). */
  radius?: number;
  name?: string;
}

/** What `setLines` did. */
export interface StrokeWrite {
  /** Vertices drawn. */
  readonly vertices: number;
  /** Lines left out whole, for want of room. */
  readonly droppedLines: number;
  /** The vertices of the lines left out. */
  readonly droppedVertices: number;
}

/** The anchor word a hidden vertex has (strokeCull.slang tests x past 1e37). */
const HIDDEN = 3.0e38;
/** Words of a vertex's properties: its row, and its flags. */
const STRIDE = 2;

/**
 * Strokes: the lines of one source, drawn wide with joins and caps
 * (docs/design/vector-drawing.md, section 4.2; CS-261, V2). The set is a
 * point mesh of vertices, drawn by the stroke kind: a per-view cull lists
 * the segments in view, and the vertex stage expands each on the screen, so
 * no per-segment work runs on the CPU or the page.
 *
 * Lines that don't fit the set's capacity are left out whole, counted, and
 * reported on `Engine.errors`.
 */
export class StrokeSet {
  readonly capacity: number;
  readonly mesh: PointMesh;
  readonly origin: Vec3;
  readonly anchor: AnchorHandle;
  readonly draw: DrawHandle;
  private readonly culler: StrokeCuller;
  private readonly material: number;
  private count_ = 0;
  private destroyed = false;

  constructor(
    private readonly engine: Engine,
    readonly world: World,
    options: StrokeSetOptions,
  ) {
    if (!(options.capacity >= 2)) {
      throw new RangeError("StrokeSet: a capacity of at least two vertices");
    }
    this.capacity = options.capacity;
    this.origin = options.origin;
    this.anchor = contentAnchor(world, options.anchor, "StrokeSet");
    this.mesh = addPointMesh(world, options.capacity, {
      stride: STRIDE,
      kind: "stroke",
      // A segment's body and its two caps.
      listFactor: 3,
    });
    this.material = world.addMaterial({
      baseColor: [1, 1, 1, 1],
      flags: MaterialFlags.unlit,
    });
    this.culler = new StrokeCuller(world.ctx, options.style ?? {}, () =>
      engine.requestRender(),
    );
    const identity = m4.mat4();
    this.draw = world.addDraw({
      mesh: this.mesh,
      parent: this.anchor,
      origin: options.origin,
      model: identity,
      radius: options.radius ?? 2e6,
      material: this.material,
      unlit: true,
      ground: false,
      billboard: { size: 1, depthTestDistance: 0 },
      name: options.name ?? "strokes",
    });
    setPointCuller(world, this.draw, this.culler, 0);
    // Nothing is drawn until written: every vertex hidden, and a line's end.
    const hidden = new Float32Array(options.capacity * 4);
    for (let i = 0; i < options.capacity; i++) {
      hidden[i * 4] = HIDDEN;
    }
    setPointAnchors(world, this.mesh, 0, hidden);
    const ends = new Uint32Array(options.capacity * STRIDE);
    for (let i = 0; i < options.capacity; i++) {
      ends[i * STRIDE + 1] = STROKE_FLAGS.last;
    }
    world.setPointProperties(this.mesh, 0, ends);
  }

  /** Its pipelines are made: until then it culls and draws nothing. */
  get ready(): boolean {
    return this.culler.ready;
  }

  /** Vertices drawn now. */
  get vertices(): number {
    return this.count_;
  }

  /** The style as resolved, and `setStyle` to change it. */
  get style() {
    return this.culler.current;
  }

  /** Changes the style (what is left out stays). A draw is translucent below opacity 1. */
  setStyle(style: StrokeStyle): void {
    this.culler.setStyle(style);
    this.engine.requestRender();
  }

  /**
   * Replaces the set's lines. Each line of two or more vertices is stored
   * as float32 meters from the origin with its distance along it, and its
   * flags; lines past the capacity are left out whole and counted.
   */
  setLines(lines: readonly StrokeLine[]): StrokeWrite {
    const anchors = new Float32Array(this.capacity * 4);
    const properties = new Uint32Array(this.capacity * STRIDE);
    let at = 0;
    let droppedLines = 0;
    let droppedVertices = 0;
    lines.forEach((line, index) => {
      const n = Math.floor(line.positions.length / 3);
      if (n < 2) {
        return;
      }
      if (at + n > this.capacity) {
        droppedLines++;
        droppedVertices += n;
        return;
      }
      const row = line.row ?? index;
      let distance = 0;
      for (let k = 0; k < n; k++) {
        const x = line.positions[k * 3]!;
        const y = line.positions[k * 3 + 1]!;
        const z = line.positions[k * 3 + 2]!;
        if (k > 0) {
          distance += Math.hypot(
            x - line.positions[k * 3 - 3]!,
            y - line.positions[k * 3 - 2]!,
            z - line.positions[k * 3 - 1]!,
          );
        }
        const v = at + k;
        anchors[v * 4] = x - this.origin[0]!;
        anchors[v * 4 + 1] = y - this.origin[1]!;
        anchors[v * 4 + 2] = z - this.origin[2]!;
        anchors[v * 4 + 3] = distance;
        let flags = 0;
        if (k === n - 1) {
          flags |= STROKE_FLAGS.last;
        }
        if ((k === 0 && line.cutStart) || (k === n - 1 && line.cutEnd)) {
          flags |= STROKE_FLAGS.cut;
        }
        properties[v * STRIDE] = row;
        properties[v * STRIDE + 1] = flags;
      }
      at += n;
    });
    for (let v = at; v < this.capacity; v++) {
      anchors[v * 4] = HIDDEN;
      properties[v * STRIDE + 1] = STROKE_FLAGS.last;
    }
    setPointAnchors(this.world, this.mesh, 0, anchors);
    this.world.setPointProperties(this.mesh, 0, properties);
    this.count_ = at;
    if (droppedLines > 0) {
      this.world.ctx.errors.report(
        "resource",
        `StrokeSet "${this.draw.name ?? "strokes"}": ${droppedLines} lines (${droppedVertices} vertices) left out; its capacity is ${this.capacity} vertices`,
      );
    }
    this.engine.requestRender();
    return { vertices: at, droppedLines, droppedVertices };
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.world.removeDraw(this.draw);
    this.culler.destroy();
    this.world.removeMaterial(this.material);
    this.world.removeMesh(this.mesh);
  }
}
