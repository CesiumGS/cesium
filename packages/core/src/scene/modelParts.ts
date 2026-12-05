/**
 * A placed model's parts and animations (CS-1563, docs/design/scene-model.md,
 * "Models and per-node transforms"): its glTF nodes, named by paths, with
 * overrides the placement holds (a matrix, show, tint and opacity), and its
 * animations, each with its own controller on the world's scene clock.
 *
 * The renderer stays flat. A placement draws each node through one
 * transform under its root, as before. Parts are a tree kept here, on the
 * CPU, and a change is applied when it is made: it composes the changed
 * node's subtree and writes those nodes' transforms or draw records once.
 * Nothing walks the tree per tick. A playing animation writes its animated
 * nodes' subtrees in a tick where its sampled time changed, and nothing
 * else; a tick where none changed (a paused clock, rate 0, a clamped
 * animation at its end) writes nothing, so the views don't redraw. Stepping
 * allocates nothing: its lists, marks and stack are typed arrays made with
 * the table.
 */
import * as m4 from "../math/mat4.ts";
import type { Mat4 } from "../math/mat4.ts";
import { MaterialFlags } from "../render/layout.ts";
import type {
  GltfAnimation,
  GltfAnimationChannel,
  GltfNode,
} from "../io/gltfTypes.ts";
import { OPAQUE_OPACITY } from "./SceneItem.ts";
import type { World } from "./World.ts";
import type { DrawHandle, TransformHandle } from "./world/types.ts";

/**
 * What runs a world's model animations (the engine): its scene clock's time
 * and a step each tick.
 */
export interface ModelAnimationHost {
  /** The scene time of `world`'s clock, in seconds (0 without a clock). */
  seconds(world: World): number;
  /**
   * Calls `step` once a tick, after the tick listeners (which move the
   * clock) and before the engine looks for changes, until the remover it
   * returns is called or `world` is removed.
   */
  animate(world: World, step: () => void): () => void;
}

/** A draw of a node, with the material it was placed with. */
export interface PartDraw {
  readonly draw: DrawHandle;
  readonly material: number;
}

/** What a placement hands its parts: its nodes' transforms and draws. */
export interface PartsInput {
  readonly world: World;
  readonly nodes: readonly (GltfNode | undefined)[];
  readonly animations: readonly GltfAnimation[];
  /** Below the root, above the nodes: the asset's RTC center and axes. */
  readonly correction: Float64Array;
  /** Each drawn node's transform (a draw's or a light's). */
  readonly transforms: ReadonlyMap<number, TransformHandle>;
  /** Each drawn node's draws. */
  readonly draws: ReadonlyMap<number, readonly PartDraw[]>;
  /** Placed with instances: node matrices are in the instances, so they stay. */
  readonly instanced: boolean;
  /** Without one (a tile's content), nothing steps animations: it has none. */
  readonly host: ModelAnimationHost | undefined;
}

const WHITE = [1, 1, 1] as const;
/** A path segment that names a node by its index in the file. */
const INDEX_SEGMENT = /^node\[(\d+)\]$/;

/** Scratch for composing and sampling, shared: no allocation per tick. */
const scratchLocal = new Float64Array(16);
const scratchOut = new Float64Array(16);
const scratchColor = new Float32Array(4);
const scratchKey = new Float64Array(4);

/**
 * A placement's parts: built on first use, so a placement nobody asks about
 * (a tile's content) costs nothing more.
 */
export class PartTable {
  readonly world: World;
  /** Each node's canonical path; undefined for a node the scene doesn't reach. */
  readonly paths: (string | undefined)[];
  /** Each node's last path segment. */
  private readonly segments: (string | undefined)[];
  private readonly nodes: readonly (GltfNode | undefined)[];
  private readonly children: number[][];
  private readonly roots: number[] = [];
  private readonly byPath = new Map<string, number>();
  /** Composed matrices relative to the model's root, 16 per node. */
  private readonly composed: Float64Array;
  /** Each node's 16 numbers of `composed`, as a view made once. */
  private readonly composedOf: Float64Array[];
  private readonly overrides = new Map<number, Float64Array>();
  private readonly hidden: Uint8Array;
  private tints: Float32Array | undefined;
  private opacities: Float32Array | undefined;
  /** Blended twins of draws' materials while their opacity is below 1. */
  private readonly twins = new Map<DrawHandle, number>();
  /** Animated TRS per node (10 numbers), from the file's and the active animations. */
  private readonly trs: Float64Array | undefined;
  /** 1 while a node's pose is an animation's. */
  private readonly animated: Uint8Array;
  /** The nodes whose `animated` is 1 (the first `animatedCount`), so a tick visits only them. */
  private animatedList: Int32Array;
  private animatedCount = 0;
  /** Scratch: the nodes a step poses; swapped with `animatedList`. */
  private posedList: Int32Array;
  /** Scratch: the nodes a step rewrites (those posed and those let go of). */
  private readonly changedList: Int32Array;
  /** Scratch: a node's mark is `mark` while it is in the list being built. */
  private readonly marks: Uint32Array;
  private mark = 0;
  /** Scratch: a depth-first walk's stack (a node is on it at most once). */
  private readonly stack: Int32Array;
  /** Each animation's time at the last step (NaN: not posed). */
  private readonly sampled: Float64Array;
  /** An animation let go of its nodes since the last step. */
  private poseDirty = false;
  private readonly handles = new Map<number, ModelPart>();
  readonly animations: readonly ModelAnimation[];
  private unanimate: (() => void) | undefined;
  private disposed = false;

  constructor(private readonly input: PartsInput) {
    this.world = input.world;
    this.nodes = input.nodes;
    const n = input.nodes.length;
    this.children = Array.from({ length: n }, () => []);
    input.nodes.forEach((node, i) => {
      if (!node) {
        return;
      }
      if (node.parent < 0) {
        this.roots.push(i);
      } else {
        this.children[node.parent]!.push(i);
      }
    });
    this.paths = new Array<string | undefined>(n).fill(undefined);
    this.segments = new Array<string | undefined>(n).fill(undefined);
    this.composed = new Float64Array(16 * n);
    this.composedOf = Array.from({ length: n }, (_, i) =>
      this.composed.subarray(i * 16, i * 16 + 16),
    );
    this.hidden = new Uint8Array(n);
    this.animated = new Uint8Array(n);
    this.animatedList = new Int32Array(n);
    this.posedList = new Int32Array(n);
    this.changedList = new Int32Array(n);
    this.marks = new Uint32Array(n);
    this.stack = new Int32Array(n);
    // Parents before children: names, then each node's composed matrix.
    const order = this.subtreeOrder(this.roots);
    // How many siblings share each name, per parent (-1: the scene's roots).
    const counts = new Map<number, Map<string, number>>();
    for (const i of order) {
      const node = input.nodes[i]!;
      if (node.name !== undefined) {
        let names = counts.get(node.parent);
        if (!names) {
          names = new Map();
          counts.set(node.parent, names);
        }
        names.set(node.name, (names.get(node.name) ?? 0) + 1);
      }
    }
    for (const i of order) {
      const node = input.nodes[i]!;
      const prefix = node.parent < 0 ? "" : this.paths[node.parent]!;
      const shared =
        node.name !== undefined &&
        (counts.get(node.parent)?.get(node.name) ?? 0) > 1;
      const seg = segment(i, node.name, shared);
      const path = `${prefix}/${seg}`;
      this.segments[i] = seg;
      this.paths[i] = path;
      this.byPath.set(path, i);
      this.compose(i);
    }
    // With instances, node matrices are in the instances; without a host,
    // nothing would step them.
    const animated = input.instanced || !input.host ? [] : input.animations;
    this.trs = animated.length > 0 ? new Float64Array(10 * n) : undefined;
    if (this.trs) {
      input.nodes.forEach((node, i) => {
        if (node?.trs) {
          this.trs!.set(node.trs, i * 10);
        }
      });
    }
    this.animations = animated.map((animation, index) =>
      ModelAnimation.make(this, animation, index),
    );
    this.sampled = new Float64Array(animated.length).fill(NaN);
  }

  /** Canonical paths, parents before children. */
  list(): string[] {
    return this.subtreeOrder(this.roots).map((i) => this.paths[i]!);
  }

  part(path: string): ModelPart {
    const index = this.resolve(path);
    if (index === undefined) {
      throw new RangeError(
        "ModelPlacement.part: no part has that path. `parts()` lists them: node names joined by '/', with node[<index>] where a name repeats or is missing.",
      );
    }
    let handle = this.handles.get(index);
    if (!handle) {
      handle = ModelPart.make(this, index, this.paths[index]!);
      this.handles.set(index, handle);
    }
    return handle;
  }

  /** A node by a path of canonical segments or node[<index>] ones. */
  private resolve(path: string): number | undefined {
    const known = this.byPath.get(path);
    if (known !== undefined) {
      return known;
    }
    if (!path.startsWith("/")) {
      return undefined;
    }
    let parent = -1;
    for (const part of path.slice(1).split("/")) {
      const list = parent < 0 ? this.roots : this.children[parent]!;
      const match = INDEX_SEGMENT.exec(part);
      const byIndex = match ? Number(match[1]) : -1;
      const next = list.find((i) => i === byIndex || this.segments[i] === part);
      if (next === undefined) {
        return undefined;
      }
      parent = next;
    }
    return parent < 0 ? undefined : parent;
  }

  name(index: number): string | undefined {
    return this.nodes[index]!.name;
  }

  // ------------------------------------------------------------- overrides

  override(index: number): Float64Array | undefined {
    return this.overrides.get(index);
  }

  setOverride(index: number, matrix: ArrayLike<number> | undefined): void {
    this.alive();
    if (matrix === undefined) {
      if (!this.overrides.delete(index)) {
        return;
      }
    } else {
      if (this.input.instanced) {
        throw new Error(
          "ModelPart.matrix: a placement with instances has its node matrices in its instances; a part's can't be set yet.",
        );
      }
      if (matrix.length !== 16 || !allFinite(matrix)) {
        throw new TypeError(
          "ModelPart.matrix: 16 finite numbers, column-major.",
        );
      }
      this.overrides.set(index, Float64Array.from(matrix));
    }
    this.rewriteSubtree(index);
  }

  /** Its matrix relative to its parent now: an override, an animation's pose, or the file's. */
  localMatrix(index: number, out: Float64Array): Float64Array {
    const override = this.overrides.get(index);
    if (override) {
      out.set(override);
    } else if (this.animated[index] && this.trs) {
      trsMatrix(this.trs, index * 10, out);
    } else {
      out.set(this.nodes[index]!.matrix);
    }
    return out;
  }

  /** Its matrix relative to the model's root (before the axis correction). */
  modelMatrix(index: number, out: Float64Array): Float64Array {
    out.set(this.composedOf[index]!);
    return out;
  }

  shown(index: number): boolean {
    return this.hidden[index] === 0;
  }

  setShown(index: number, show: boolean): void {
    this.alive();
    const hidden = show ? 0 : 1;
    if (this.hidden[index] === hidden) {
      return;
    }
    this.hidden[index] = hidden;
    // A hidden part hides its subtree, which can't show again below it.
    const visible = this.ancestorsShown(index);
    this.walk(index, visible, (i, parentVisible) => {
      const v = parentVisible && this.hidden[i] === 0;
      const transform = this.input.transforms.get(i);
      if (transform) {
        this.world.setTransformVisible(transform, v);
      }
      return v;
    });
  }

  tint(index: number): readonly [number, number, number] {
    const t = this.tints;
    return t
      ? [t[index * 3]!, t[index * 3 + 1]!, t[index * 3 + 2]!]
      : [WHITE[0], WHITE[1], WHITE[2]];
  }

  opacity(index: number): number {
    return this.opacities?.[index] ?? 1;
  }

  setLook(
    index: number,
    tint: readonly number[] | undefined,
    opacity: number | undefined,
  ): void {
    this.alive();
    if (tint !== undefined) {
      if (tint.length !== 3 || !allFinite(tint)) {
        throw new TypeError(
          "ModelPart.tint: three finite numbers, linear RGB.",
        );
      }
    }
    if (opacity !== undefined && !(opacity >= 0 && opacity <= 1)) {
      throw new RangeError("ModelPart.opacity: a number from 0 to 1.");
    }
    const n = this.nodes.length;
    if (!this.tints) {
      this.tints = new Float32Array(3 * n).fill(1);
      this.opacities = new Float32Array(n).fill(1);
    }
    if (tint) {
      this.tints.set(tint, index * 3);
    }
    if (opacity !== undefined) {
      this.opacities![index] = opacity;
    }
    // Tint and opacity compose down the subtree, as a group's into its items.
    const start = this.ancestorsLook(index);
    this.walk(index, start, (i, above) => {
      const t = this.tints!;
      const look = [
        above[0] * t[i * 3]!,
        above[1] * t[i * 3 + 1]!,
        above[2] * t[i * 3 + 2]!,
        above[3] * this.opacities![i]!,
      ] as const;
      for (const { draw, material } of this.input.draws.get(i) ?? []) {
        this.applyLook(draw, material, look);
      }
      return look;
    });
  }

  private applyLook(
    draw: DrawHandle,
    material: number,
    look: readonly [number, number, number, number],
  ): void {
    const world = this.world;
    scratchColor.set(look);
    world.setColor(draw, scratchColor);
    const twin = this.twins.get(draw);
    if (look[3] < OPAQUE_OPACITY) {
      if (twin === undefined) {
        const blended = world.materialWithFlags(
          material,
          MaterialFlags.alphaBlend | MaterialFlags.blendedOnly,
        );
        world.setDrawMaterial(draw, blended);
        this.twins.set(draw, blended);
      }
    } else if (twin !== undefined) {
      world.setDrawMaterial(draw, material);
      world.removeMaterial(twin);
      this.twins.delete(draw);
    }
    world.setVisible(draw, look[3] > 0);
  }

  // ------------------------------------------------------------ animation

  /** Starts or stops stepping with the engine's ticks, as playing needs. */
  updateTicking(): void {
    let playing = false;
    for (let a = 0; a < this.animations.length; a++) {
      playing ||= this.animations[a]!.playing;
    }
    const host = this.input.host;
    if (playing && !this.unanimate && host && !this.disposed) {
      this.unanimate = host.animate(this.world, () => this.step());
    } else if (!playing && this.unanimate) {
      this.unanimate();
      this.unanimate = undefined;
    }
  }

  /** The scene time of the placement's world. */
  now(): number {
    return this.input.host?.seconds(this.world) ?? 0;
  }

  /** Animation `index` was stopped: its nodes go back at the next step. */
  letGo(index: number): void {
    this.sampled[index] = NaN;
    this.poseDirty = true;
  }

  /**
   * Poses the active animations at the scene time now. When no active
   * animation's time changed and none let go of its nodes, it writes
   * nothing: the views see no change.
   */
  step(): void {
    if (this.disposed || !this.trs || this.world.destroyed) {
      return;
    }
    const animations = this.animations;
    const now = this.now();
    let changed = this.poseDirty;
    let ended = false;
    for (let a = 0; a < animations.length; a++) {
      const animation = animations[a]!;
      if (!animation.active) {
        continue;
      }
      const wasPlaying = animation.playing;
      const t = animation.advance(now);
      ended ||= wasPlaying && !animation.playing;
      if (t !== this.sampled[a]) {
        this.sampled[a] = t;
        changed = true;
      }
    }
    if (ended) {
      this.updateTicking();
    }
    if (!changed) {
      return;
    }
    this.poseDirty = false;
    const trs = this.trs;
    // Every node an animation moved goes back to the file's pose first, so
    // a stopped animation lets go of its nodes.
    const touched = this.animatedList;
    const touchedCount = this.animatedCount;
    for (let k = 0; k < touchedCount; k++) {
      const i = touched[k]!;
      trs.set(this.nodes[i]!.trs!, i * 10);
      this.animated[i] = 0;
    }
    const posed = this.posedList;
    let posedCount = 0;
    // Lower indices first: a later animation on the same property wins.
    for (let a = 0; a < animations.length; a++) {
      const animation = animations[a]!;
      if (!animation.active) {
        continue;
      }
      const t = this.sampled[a]!;
      const channels = animation.channels;
      for (let c = 0; c < channels.length; c++) {
        const channel = channels[c]!;
        sampleInto(
          channel,
          t,
          trs,
          channel.node * 10 + PATH_OFFSET[channel.path],
        );
        if (!this.animated[channel.node]) {
          this.animated[channel.node] = 1;
          posed[posedCount++] = channel.node;
        }
      }
    }
    this.animatedList = posed;
    this.animatedCount = posedCount;
    this.posedList = touched;
    // The nodes posed now, and those let go of, each once.
    const mark = this.nextMark();
    const list = this.changedList;
    let count = 0;
    for (let k = 0; k < touchedCount; k++) {
      const i = touched[k]!;
      if (this.marks[i] !== mark) {
        this.marks[i] = mark;
        list[count++] = i;
      }
    }
    for (let k = 0; k < posedCount; k++) {
      const i = posed[k]!;
      if (this.marks[i] !== mark) {
        this.marks[i] = mark;
        list[count++] = i;
      }
    }
    this.rewrite(list, count);
  }

  // ------------------------------------------------------------- composing

  /** A mark no node holds yet. */
  private nextMark(): number {
    if (this.mark === 0xffffffff) {
      this.marks.fill(0);
      this.mark = 0;
    }
    return ++this.mark;
  }

  /**
   * Composes the subtrees under the first `count` nodes of `changed` and
   * writes their transforms. A node with a changed ancestor is composed
   * with that ancestor's subtree.
   */
  private rewrite(changed: Int32Array, count: number): void {
    const mark = this.nextMark();
    for (let k = 0; k < count; k++) {
      this.marks[changed[k]!] = mark;
    }
    for (let k = 0; k < count; k++) {
      const index = changed[k]!;
      let up = this.nodes[index]!.parent;
      while (up >= 0 && this.marks[up] !== mark) {
        up = this.nodes[up]!.parent;
      }
      if (up < 0) {
        this.rewriteSubtree(index);
      }
    }
  }

  /** Composes `start`'s subtree and writes its transforms; no recursion, no allocation. */
  private rewriteSubtree(start: number): void {
    const stack = this.stack;
    let top = 0;
    stack[top++] = start;
    while (top > 0) {
      const i = stack[--top]!;
      this.compose(i);
      const transform = this.input.transforms.get(i);
      if (transform) {
        m4.multiply(scratchOut, this.input.correction, this.composedOf[i]!);
        this.world.setTransform(transform, scratchOut);
      }
      const kids = this.children[i]!;
      for (let c = kids.length - 1; c >= 0; c--) {
        stack[top++] = kids[c]!;
      }
    }
  }

  private compose(i: number): void {
    const parent = this.nodes[i]!.parent;
    const local = this.localMatrix(i, scratchLocal);
    const into = this.composedOf[i]!;
    if (parent < 0) {
      into.set(local);
    } else {
      m4.multiply(into, this.composedOf[parent]!, local);
    }
  }

  /**
   * Depth first from `start`, a value handed from parent to child; no
   * recursion. For a change a host makes (show, tint, opacity), not a tick's.
   */
  private walk<T>(
    start: number,
    value: T,
    visit: (index: number, fromParent: T) => T,
  ): void {
    const stack: Array<[number, T]> = [[start, value]];
    while (stack.length > 0) {
      const [i, v] = stack.pop()!;
      const out = visit(i, v);
      const kids = this.children[i]!;
      for (let c = kids.length - 1; c >= 0; c--) {
        stack.push([kids[c]!, out]);
      }
    }
  }

  private subtreeOrder(starts: readonly number[]): number[] {
    const order: number[] = [];
    for (const start of starts) {
      this.walk(start, 0, (i) => {
        order.push(i);
        return 0;
      });
    }
    return order;
  }

  private ancestorsShown(index: number): boolean {
    for (
      let up = this.nodes[index]!.parent;
      up >= 0;
      up = this.nodes[up]!.parent
    ) {
      if (this.hidden[up]) {
        return false;
      }
    }
    return true;
  }

  private ancestorsLook(
    index: number,
  ): readonly [number, number, number, number] {
    const look: [number, number, number, number] = [1, 1, 1, 1];
    for (
      let up = this.nodes[index]!.parent;
      up >= 0;
      up = this.nodes[up]!.parent
    ) {
      look[0] *= this.tints![up * 3]!;
      look[1] *= this.tints![up * 3 + 1]!;
      look[2] *= this.tints![up * 3 + 2]!;
      look[3] *= this.opacities![up]!;
    }
    return look;
  }

  private alive(): void {
    if (this.disposed) {
      throw new Error("ModelPart: its placement was removed.");
    }
  }

  /** @internal Its placement's draws were removed: frees twins, stops stepping. */
  dispose(): void {
    this.disposed = true;
    this.unanimate?.();
    this.unanimate = undefined;
    for (const twin of this.twins.values()) {
      this.world.removeMaterial(twin);
    }
    this.twins.clear();
  }

  /** @internal Whether the placement is gone. */
  get removed(): boolean {
    return this.disposed;
  }
}

/**
 * One part of a placed model: a glTF node, named by its path, with the
 * overrides this placement holds for it. Overrides belong to the placement:
 * another placement of the same model is unchanged.
 * @experimental Its shape waits on the API review (CS-102).
 */
export class ModelPart {
  /** @internal The engine's own modules make one here: the constructor is private. */
  static make(table: PartTable, index: number, path: string): ModelPart {
    return new ModelPart(table, index, path);
  }

  /** Use `ModelPlacement.part`. */
  private constructor(
    private readonly table: PartTable,
    /** @internal Its node's index in the file's `nodes`. */
    readonly index: number,
    /** Its path: node names joined by '/', from the scene's root. */
    readonly path: string,
  ) {}

  /** Its node's name in the file, if it has one. */
  get name(): string | undefined {
    return this.table.name(this.index);
  }

  /**
   * Its matrix relative to its parent part, set by this placement
   * (column-major), or undefined: the file's, or its animation's. An
   * override holds against animation. Setting it moves its subtree.
   */
  get matrix(): Mat4 | undefined {
    const m = this.table.override(this.index);
    return m ? Float64Array.from(m) : undefined;
  }
  set matrix(matrix: ArrayLike<number> | undefined) {
    this.table.setOverride(this.index, matrix);
  }

  /** Its matrix relative to its parent now: the override, an animation's pose, or the file's. */
  localMatrix(out: Float64Array = new Float64Array(16)): Float64Array {
    return this.table.localMatrix(this.index, out);
  }

  /**
   * Its matrix relative to the model's root now, in the file's axes (before
   * the placement's axis correction).
   */
  modelMatrix(out: Float64Array = new Float64Array(16)): Float64Array {
    return this.table.modelMatrix(this.index, out);
  }

  /** Whether it draws. Hiding a part hides its subtree. Default true. */
  get show(): boolean {
    return this.table.shown(this.index);
  }
  set show(show: boolean) {
    this.table.setShown(this.index, show);
  }

  /**
   * A tint multiplied with its materials, linear RGB. It composes down its
   * subtree, so a child's is multiplied with its parents'. Default white.
   */
  get tint(): readonly [number, number, number] {
    return this.table.tint(this.index);
  }
  set tint(tint: readonly [number, number, number]) {
    this.table.setLook(this.index, tint, undefined);
  }

  /**
   * From 0 to 1, multiplied down its subtree as its tint is. Below 1 it
   * draws blended; at 0 it doesn't draw. Default 1.
   */
  get opacity(): number {
    return this.table.opacity(this.index);
  }
  set opacity(opacity: number) {
    this.table.setLook(this.index, undefined, opacity);
  }
}

/**
 * One of a placed model's glTF animations, with this placement's own
 * controller on its world's scene clock (`Engine.cameras.setClock`): its
 * time is the scene time's, scaled by `rate`, so scrubbing the clock
 * scrubs it, and a paused clock holds it. Two placements of one model
 * animate apart, by `timeOffset`. Stopped until played; the file's pose
 * shows while it is stopped. Not looping, it stops playing when it reaches
 * its end (its start, at a negative rate) and holds that pose.
 * @experimental Its shape waits on the API review (CS-102).
 */
export class ModelAnimation {
  private playing_ = false;
  private active_ = false;
  private rate_ = 1;
  private loop_ = true;
  private timeOffset_ = 0;
  /** Its time at `anchorScene`, in its own seconds. */
  private anchorTime = 0;
  private anchorScene = 0;

  /** @internal The engine's own modules make one here: the constructor is private. */
  static make(
    table: PartTable,
    animation: GltfAnimation,
    index: number,
  ): ModelAnimation {
    return new ModelAnimation(table, animation, index);
  }

  /** Use `ModelPlacement.animations`. */
  private constructor(
    private readonly table: PartTable,
    private readonly animation: GltfAnimation,
    /** Its index in the file's `animations`. */
    readonly index: number,
  ) {}

  /** Its name in the file, if it has one. */
  get name(): string | undefined {
    return this.animation.name;
  }

  /** Its length: its last key's time, in seconds. */
  get duration(): number {
    return this.animation.duration;
  }

  /** @internal Its channels. */
  get channels(): readonly GltfAnimationChannel[] {
    return this.animation.channels;
  }

  /**
   * Whether it moves with the scene clock: from `play` until `pause`,
   * `stop`, or, not looping, its end.
   */
  get playing(): boolean {
    return this.playing_;
  }

  /** @internal Whether it poses its nodes (played or set to a time, not stopped). */
  get active(): boolean {
    return this.active_;
  }

  /**
   * Its seconds per scene second: 1 plays at the clock's pace, 2 twice as
   * fast, a negative rate backward. Finite.
   */
  get rate(): number {
    return this.rate_;
  }
  set rate(rate: number) {
    this.alive("rate");
    if (!Number.isFinite(rate)) {
      throw new RangeError("ModelAnimation.rate: a finite number.");
    }
    this.rebase();
    this.rate_ = rate;
  }

  /** Whether it repeats past its end (default), or holds its first or last pose. */
  get loop(): boolean {
    return this.loop_;
  }
  set loop(loop: boolean) {
    this.alive("loop");
    this.rebase();
    this.loop_ = loop;
    this.pose();
  }

  /**
   * Its time offset on the scene clock, in scene seconds: it starts that
   * far into its run, so two placements of one model with different
   * offsets animate apart on one clock (scene-model.md, "Animation plays
   * through the item"). Its local time is `rate` times the scene seconds
   * it has played, plus `rate` times this offset. Default 0. Finite.
   * Changing it moves a running or paused animation by the difference, and
   * a stopped one starts at the new offset when played. `stop` keeps it.
   */
  get timeOffset(): number {
    return this.timeOffset_;
  }
  set timeOffset(seconds: number) {
    if (!Number.isFinite(seconds)) {
      throw new RangeError(
        "ModelAnimation.timeOffset: a finite number of seconds.",
      );
    }
    this.alive("timeOffset");
    if (this.active_) {
      this.rebase();
      this.anchorTime += this.rate_ * (seconds - this.timeOffset_);
    }
    this.timeOffset_ = seconds;
    this.pose();
  }

  /**
   * Plays from its time now (from its time offset when stopped), with the
   * scene clock. Not looping and at its
   * end, it has nowhere to go: it stays there, not playing.
   */
  play(): void {
    this.alive("play");
    if (this.playing_) {
      return;
    }
    if (!this.active_) {
      this.anchorTime = this.rate_ * this.timeOffset_;
    }
    this.anchorScene = this.table.now();
    this.playing_ = true;
    this.active_ = true;
    this.table.updateTicking();
    this.pose();
  }

  /** Holds it at its time now. */
  pause(): void {
    this.alive("pause");
    if (!this.playing_) {
      return;
    }
    this.rebase();
    this.playing_ = false;
    this.table.updateTicking();
  }

  /** Stops it, back to its start (its time offset when played again), and gives its nodes back their file pose. */
  stop(): void {
    this.alive("stop");
    this.playing_ = false;
    this.active_ = false;
    this.anchorTime = 0;
    this.table.letGo(this.index);
    this.table.updateTicking();
    this.pose();
  }

  /** @internal Its time at scene time `scene`. */
  timeAt(scene: number): number {
    const raw =
      this.anchorTime +
      (this.playing_ ? this.rate_ * (scene - this.anchorScene) : 0);
    const d = this.animation.duration;
    if (d <= 0) {
      return 0;
    }
    if (this.loop_) {
      return ((raw % d) + d) % d;
    }
    return Math.min(Math.max(raw, 0), d);
  }

  /**
   * @internal Its time at scene time `scene`, for a step. Playing and not
   * looping, at its end (its start at a negative rate) it stops playing
   * there, held.
   */
  advance(scene: number): number {
    const t = this.timeAt(scene);
    if (this.playing_ && !this.loop_) {
      const d = this.animation.duration;
      const atEnd =
        d <= 0 || (this.rate_ > 0 && t >= d) || (this.rate_ < 0 && t <= 0);
      if (atEnd) {
        this.anchorTime = t;
        this.anchorScene = scene;
        this.playing_ = false;
      }
    }
    return t;
  }

  /** Keeps its time continuous across a change of rate, loop or play. */
  private rebase(): void {
    const now = this.table.now();
    this.anchorTime = this.timeAt(now);
    this.anchorScene = now;
  }

  private pose(): void {
    this.table.step();
  }

  private alive(what: string): void {
    if (this.table.removed) {
      throw new Error(`ModelAnimation.${what}: its placement was removed.`);
    }
  }
}

/** Where each path's numbers start in a node's 10 TRS numbers. */
const PATH_OFFSET = { translation: 0, rotation: 3, scale: 7 } as const;

/**
 * Samples `channel` at `t` seconds into `out` at `offset`: STEP holds the
 * key at or before `t`; LINEAR interpolates (rotation by spherical linear
 * interpolation); CUBICSPLINE is glTF's cubic Hermite spline. Before the
 * first key it holds the first, after the last the last.
 */
export function sampleInto(
  channel: GltfAnimationChannel,
  t: number,
  out: Float64Array,
  offset: number,
): void {
  const { times, values, interpolation } = channel;
  const n = channel.path === "rotation" ? 4 : 3;
  const cubic = interpolation === "CUBICSPLINE";
  const stride = cubic ? 3 * n : n;
  // Key k's value starts at k * stride + skip (after its in-tangent for
  // CUBICSPLINE). Inline, not a closure: this runs per channel per tick.
  const skip = cubic ? n : 0;
  const last = times.length - 1;
  if (t <= times[0]! || last === 0) {
    copy(values, skip, n, out, offset);
    return;
  }
  if (t >= times[last]!) {
    copy(values, last * stride + skip, n, out, offset);
    return;
  }
  // The key at or before t: binary search.
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const t0 = times[lo]!;
  const t1 = times[hi]!;
  const span = t1 - t0;
  const s = span > 0 ? (t - t0) / span : 0;
  if (interpolation === "STEP") {
    copy(values, lo * stride + skip, n, out, offset);
    return;
  }
  if (cubic) {
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    const v0 = lo * stride + skip;
    const v1 = hi * stride + skip;
    const out0 = v0 + n; // key lo's out-tangent
    const in1 = hi * stride; // key hi's in-tangent
    for (let c = 0; c < n; c++) {
      out[offset + c] =
        h00 * values[v0 + c]! +
        h10 * span * values[out0 + c]! +
        h01 * values[v1 + c]! +
        h11 * span * values[in1 + c]!;
    }
    if (n === 4) {
      normalize4(out, offset);
    }
    return;
  }
  const a0 = lo * stride + skip;
  const b0 = hi * stride + skip;
  if (n === 4) {
    slerp(values, a0, b0, s, out, offset);
    return;
  }
  for (let c = 0; c < 3; c++) {
    const a = values[a0 + c]!;
    out[offset + c] = a + (values[b0 + c]! - a) * s;
  }
}

function copy(
  from: Float32Array,
  start: number,
  n: number,
  out: Float64Array,
  offset: number,
): void {
  for (let c = 0; c < n; c++) {
    out[offset + c] = from[start + c]!;
  }
  if (n === 4) {
    normalize4(out, offset);
  }
}

/** Spherical linear interpolation of two quaternions, the shorter way. */
function slerp(
  values: Float32Array,
  a: number,
  b: number,
  s: number,
  out: Float64Array,
  offset: number,
): void {
  const q = scratchKey;
  for (let c = 0; c < 4; c++) {
    q[c] = values[b + c]!;
  }
  let cos =
    values[a]! * q[0]! +
    values[a + 1]! * q[1]! +
    values[a + 2]! * q[2]! +
    values[a + 3]! * q[3]!;
  if (cos < 0) {
    cos = -cos;
    for (let c = 0; c < 4; c++) {
      q[c] = -q[c]!;
    }
  }
  let wa: number;
  let wb: number;
  if (cos > 0.9995) {
    // Nearly the same: linear, then normalized.
    wa = 1 - s;
    wb = s;
  } else {
    const angle = Math.acos(Math.min(cos, 1));
    const sin = Math.sin(angle);
    wa = Math.sin((1 - s) * angle) / sin;
    wb = Math.sin(s * angle) / sin;
  }
  for (let c = 0; c < 4; c++) {
    out[offset + c] = wa * values[a + c]! + wb * q[c]!;
  }
  normalize4(out, offset);
}

function normalize4(out: Float64Array, offset: number): void {
  const len = Math.hypot(
    out[offset]!,
    out[offset + 1]!,
    out[offset + 2]!,
    out[offset + 3]!,
  );
  if (len > 0) {
    for (let c = 0; c < 4; c++) {
      out[offset + c] = out[offset + c]! / len;
    }
  } else {
    out[offset] = out[offset + 1] = out[offset + 2] = 0;
    out[offset + 3] = 1;
  }
}

/** T × R × S from 10 TRS numbers at `at`, as glTF composes a node's matrix. */
export function trsMatrix(
  trs: Float64Array,
  at: number,
  out: Float64Array,
): Float64Array {
  const x = trs[at + 3]!;
  const y = trs[at + 4]!;
  const z = trs[at + 5]!;
  const w = trs[at + 6]!;
  const sx = trs[at + 7]!;
  const sy = trs[at + 8]!;
  const sz = trs[at + 9]!;
  out[0] = (1 - 2 * (y * y + z * z)) * sx;
  out[1] = 2 * (x * y + z * w) * sx;
  out[2] = 2 * (x * z - y * w) * sx;
  out[3] = 0;
  out[4] = 2 * (x * y - z * w) * sy;
  out[5] = (1 - 2 * (x * x + z * z)) * sy;
  out[6] = 2 * (y * z + x * w) * sy;
  out[7] = 0;
  out[8] = 2 * (x * z + y * w) * sz;
  out[9] = 2 * (y * z - x * w) * sz;
  out[10] = (1 - 2 * (x * x + y * y)) * sz;
  out[11] = 0;
  out[12] = trs[at]!;
  out[13] = trs[at + 1]!;
  out[14] = trs[at + 2]!;
  out[15] = 1;
  return out;
}

/**
 * A node's path segment among its siblings: its name, when it has one that
 * no sibling shares, holds no '/' and doesn't read as an index segment;
 * otherwise `node[<its index in the file>]`, which doesn't shift when a
 * sibling is added elsewhere.
 */
function segment(
  index: number,
  name: string | undefined,
  shared: boolean,
): string {
  if (
    name !== undefined &&
    name !== "" &&
    !shared &&
    !name.includes("/") &&
    !INDEX_SEGMENT.test(name)
  ) {
    return name;
  }
  return `node[${index}]`;
}

function allFinite(values: ArrayLike<number>): boolean {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      return false;
    }
  }
  return true;
}
