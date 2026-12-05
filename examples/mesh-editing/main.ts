import {
  Ellipsoid,
  createBox,
  eastNorthUpToFixedFrame,
  fromDegrees,
  mat4,
  vec3,
  type DrawHandle,
  type DrawOptions,
  type MeshData,
  type MeshHandle,
  type PickResult,
} from "cesium";
import type { ExampleContext } from "../types.ts";
import { makeRig, type Rig } from "../csg/viewMath.ts";
import {
  edgesData,
  facesData,
  meshBytes,
  splitFor,
  type Split,
} from "./buffers.ts";
import { Baseline, DragCost, STRATEGY_LABELS, type Strategy } from "./cost.ts";
import { Drag, grabPoint, type DragAxis } from "./drag.ts";
import { barMatrix, markerMatrix } from "./highlights.ts";
import { hitTest } from "./hits.ts";
import {
  History,
  commitDrag,
  nudge as nudgeEdit,
  reset as resetEdit,
} from "./history.ts";
import {
  SHAPES,
  boundsOf,
  elementCenter,
  elementCount,
  elementNormal,
  elementVertices,
  isShapeName,
  topologyOf,
  vertexAt,
  vertexCount,
  type EditMesh,
  type ElementKind,
  type MeshElement,
  type ShapeName,
  type Topology,
  type V3,
} from "./mesh.ts";
import { CSS } from "./styles.ts";

/**
 * Mesh editing (examples/mesh-editing/DESIGN.md): a plain polygon mesh the
 * page owns, edited directly. Pick a vertex, an edge or a face and drag it;
 * the engine is told about each change as new geometry, at most once a
 * tick, and the page measures what that costs.
 *
 * - The mesh is plain data (`mesh.ts`): float64 vertices in meters (east,
 *   north and up at the site) and polygon faces. Faces are drawn flat, each
 *   a feature, so the engine's pick names the face (`buffers.ts`).
 * - Hover and selection are tested on the page's own copy (`hits.ts`): at
 *   the pointer's pace, and for vertices and edges, which aren't features.
 * - A drag (`drag.ts`) moves the element in the plane facing the camera, or
 *   along its normal with Shift; each step is one undo step on release
 *   (`history.ts`).
 * - How the engine is fed is an A/B: "split" moves the faces and edges a
 *   drag touches into small draws of their own and rebuilds only those
 *   each tick; "whole" replaces the mesh's draws each tick. The engine has
 *   no call that writes into an existing mesh, so both make new meshes.
 * - What a drag costs (`cost.ts`) is the engine's own count of the tick's
 *   GPU work (`Engine.trackGpuWork`, `FrameStats.work`), its render time
 *   and GPU time, beside the bytes the page handed it.
 */

const SITE = fromDegrees(-75.1652, 39.9526, 0);
const DEG = Math.PI / 180;

type Rgba = [number, number, number, number];
/** Linear RGBA. */
const COLORS = {
  face: [0.6, 0.64, 0.7, 1] as Rgba,
  edge: [0.02, 0.025, 0.035, 1] as Rgba,
  marker: [0.06, 0.07, 0.09, 1] as Rgba,
  hover: [0.05, 0.32, 1, 1] as Rgba,
  select: [1, 0.2, 0.01, 1] as Rgba,
  ground: [0.22, 0.23, 0.25, 1] as Rgba,
  grid: [0.1, 0.105, 0.115, 1] as Rgba,
};

const MODES: ReadonlyArray<readonly [ElementKind, string, string]> = [
  ["vertex", "Vertex", "1"],
  ["edge", "Edge", "2"],
  ["face", "Face", "3"],
];
const MODE_NAMES: Record<ElementKind, string> = {
  vertex: "vertex",
  edge: "edge",
  face: "face",
};
const isMode = (value: string | undefined): value is ElementKind =>
  value === "vertex" || value === "edge" || value === "face";

/** The longest drag, in mesh sizes (the box's diagonal): a drag along a normal seen nearly end-on stays near. */
const DRAG_LIMIT = 3;
/** A keyboard nudge, m. */
const NUDGE = 0.1;
/** A pointer must move this far, pixels, before a press on an element is a drag. */
const DRAG_PIXELS = 3;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

/**
 * A button that can't act now says so (`aria-disabled`) but keeps its place
 * in the tab order and its focus; its handler ignores the click.
 */
const setAvailable = (button: HTMLButtonElement, on: boolean) =>
  button.setAttribute("aria-disabled", String(!on));
const available = (event: Event) =>
  (event.currentTarget as HTMLElement).getAttribute("aria-disabled") !== "true";

/** Meters, two decimals, with a true minus sign. */
const m = (value: number) =>
  `${value < -0.004 ? "−" : ""}${Math.abs(value).toFixed(2)}`;
const at = (p: V3) => `${m(p[0])}, ${m(p[1])}, ${m(p[2])} m`;
const describe = (e: MeshElement) => `${MODE_NAMES[e.kind]} ${e.index}`;
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** "a vertex", "an edge", "a face". */
const article = (noun: string) =>
  `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;
/** A color key: what is under the pointer, or what is selected. */
const swatch = (kind: "hover" | "select") => {
  const span = el("span", { className: "me-swatch" });
  span.dataset.kind = kind;
  return span;
};
const same = (a: MeshElement | undefined, b: MeshElement | undefined) =>
  a?.kind === b?.kind && a?.index === b?.index;

/** A mesh and its draw, replaced together. */
interface Part {
  mesh: MeshHandle;
  draw: DrawHandle;
}

export async function run({
  viewer,
  panel,
  params,
  setParams,
  signal,
  scope,
}: ExampleContext) {
  const { engine, world, view } = viewer;
  viewer.creditsShown = false;
  viewer.setControls("orbit");
  view.background = "color";
  view.clearColor = [0.045, 0.05, 0.06];
  view.lighting.environment = "procedural";
  view.shadows = true;
  viewer.setSun(150, 40);
  // The engine's own count of the CPU-side GPU work per tick (`FrameStats.work`).
  const counting = engine.trackGpuWork();

  // ------------------------------------------- the site's reference frame
  const ellipsoid = Ellipsoid.WGS84;
  const origin = ellipsoid.cartographicToCartesian(SITE, vec3.vec3());
  const enu = eastNorthUpToFixedFrame(origin, ellipsoid, mat4.mat4());
  mat4.setTranslation(enu, vec3.vec3());
  const axes = [
    [enu[0]!, enu[1]!, enu[2]!],
    [enu[4]!, enu[5]!, enu[6]!],
    [enu[8]!, enu[9]!, enu[10]!],
  ] as const;
  const ecef = (p: V3) =>
    Float64Array.from(
      [0, 1, 2],
      (k) =>
        origin[k]! +
        axes[0][k]! * p[0] +
        axes[1][k]! * p[1] +
        axes[2][k]! * p[2],
    );
  const rig = (): Rig | undefined => {
    const width = viewer.canvas.clientWidth;
    const height = viewer.canvas.clientHeight;
    if (!width || !height) {
      return undefined;
    }
    const camera = view.camera;
    return makeRig(
      camera,
      camera.fovy(width / height),
      width,
      height,
      origin,
      axes,
    );
  };

  const material = world.addMaterial({
    baseColor: [1, 1, 1, 1],
    roughness: 0.7,
  });
  const place = { origin, model: enu, material };
  /** Meshes the page gave the engine since the last tick: a tick without any is a baseline tick. */
  let meshesThisTick = 0;
  const addPart = (
    data: MeshData,
    options: Omit<DrawOptions, "mesh">,
  ): Part => {
    const mesh = world.addMesh(data);
    meshesThisTick++;
    return { mesh, draw: world.addDraw({ ...place, ...options, mesh }) };
  };
  const dropPart = (part: Part | undefined) => {
    if (part) {
      world.removeDraw(part.draw);
      world.removeMesh(part.mesh);
    }
  };

  // The ground: a slab with a grid of 1 m lines, for scale.
  const ground = world.addMesh(createBox());
  world.addDraw({
    ...place,
    mesh: ground,
    model: mat4.multiply(
      mat4.mat4(),
      enu,
      mat4.setTranslation(
        mat4.fromScale(mat4.mat4(), 12, 12, 0.1),
        vec3.vec3(0, 0, -0.05),
      ),
    ),
    color: COLORS.ground,
    name: "ground",
    id: "ground",
  });
  {
    const lines: number[] = [];
    for (let i = -6; i <= 6; i++) {
      lines.push(i, -6, 0.001, i, 6, 0.001, -6, i, 0.001, 6, i, 0.001);
    }
    const positions = Float32Array.from(lines);
    world.addDraw({
      ...place,
      mesh: world.addMesh({
        positions,
        indices: Uint32Array.from(
          { length: positions.length / 3 },
          (_, i) => i,
        ),
        topology: "line-list",
      }),
      color: COLORS.grid,
      name: "grid",
      id: "grid",
    });
  }

  // ------------------------------------------------------------ the state
  let shape: ShapeName = isShapeName(params.shape) ? params.shape : "box";
  let mode: ElementKind = isMode(params.mode) ? params.mode : "vertex";
  let strategy: Strategy = params.feed === "whole" ? "whole" : "split";
  let mesh: EditMesh;
  let topology: Topology;
  let original: Float64Array;
  /** Sizes that follow the mesh's: markers, edge bars and the highlight's lift, m. */
  let sizes = { marker: 0.04, bar: 0.016, lift: 0.004, span: 1 };
  const history = new History();
  let hover: MeshElement | undefined;
  let selected: MeshElement | undefined;
  /** What the engine's pick said of the latest click. */
  let enginePick: string | undefined;

  /** The mesh's draws, whole (or, during a split drag, the static rest), and a split drag's live ones. */
  const parts: {
    faces?: Part;
    edges?: Part;
    liveFaces?: Part;
    liveEdges?: Part;
    hoverFace?: Part;
    selectFace?: Part;
  } = {};
  let markers: Part | undefined;
  /** Instance 0: the hovered edge, 1: the selected one. */
  let bars: Part | undefined;
  const faceOptions = (id: string): Omit<DrawOptions, "mesh"> => ({
    color: COLORS.face,
    doubleSided: true,
    name: "mesh faces",
    id,
  });
  const edgeOptions = (id: string): Omit<DrawOptions, "mesh"> => ({
    color: COLORS.edge,
    unlit: true,
    name: "mesh edges",
    id,
  });

  /** Replaces the whole mesh's draws; the bytes and meshes handed to the engine. */
  const buildWhole = (): { bytes: number; meshes: number } => {
    for (const key of ["faces", "edges", "liveFaces", "liveEdges"] as const) {
      dropPart(parts[key]);
      parts[key] = undefined;
    }
    const faces = facesData(mesh);
    const edges = edgesData(mesh, topology);
    parts.faces = addPart(faces, faceOptions("mesh-faces"));
    parts.edges = addPart(edges, edgeOptions("mesh-edges"));
    return { bytes: meshBytes(faces) + meshBytes(edges), meshes: 2 };
  };

  /** A split drag's draws: `which` the static rest, made once, or the live part, each tick. */
  const buildSplit = (split: Split, which: "static" | "live") => {
    let bytes = 0;
    let meshes = 0;
    const keys =
      which === "static"
        ? (["faces", "edges"] as const)
        : (["liveFaces", "liveEdges"] as const);
    for (const key of keys) {
      dropPart(parts[key]);
      parts[key] = undefined;
    }
    const faceList = which === "static" ? split.staticFaces : split.liveFaces;
    const edgeList = which === "static" ? split.staticEdges : split.liveEdges;
    if (faceList.length > 0) {
      const data = facesData(mesh, faceList);
      parts[keys[0]] = addPart(data, faceOptions(`mesh-faces-${which}`));
      bytes += meshBytes(data);
      meshes++;
    }
    if (edgeList.length > 0) {
      const data = edgesData(mesh, topology, edgeList);
      parts[keys[1]] = addPart(data, edgeOptions(`mesh-edges-${which}`));
      bytes += meshBytes(data);
      meshes++;
    }
    return { bytes, meshes };
  };

  // ------------------------------------------------- markers and highlights
  const buildMarkers = () => {
    dropPart(markers);
    const n = vertexCount(mesh);
    const matrices = new Float64Array(n * 16);
    const tints = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) {
      matrices.set(markerMatrix(vertexAt(mesh, v), sizes.marker), v * 16);
      tints.set(COLORS.marker, v * 4);
    }
    markers = addPart(createBox(), {
      instances: {
        matrices,
        tints,
        featureIds: Uint32Array.from({ length: n }, (_, v) => v),
      },
      unlit: true,
      name: "vertex markers",
      id: "vertex-markers",
    });
    dropPart(bars);
    bars = addPart(createBox(), {
      instances: {
        matrices: new Float64Array(32),
        tints: new Float32Array([...COLORS.hover, ...COLORS.select]),
      },
      unlit: true,
      name: "edge highlight",
      id: "edge-highlight",
    });
    world.setInstance(bars.draw, 0, { visible: false });
    world.setInstance(bars.draw, 1, { visible: false });
  };
  /** Which vertices the selection holds. */
  const selectedVertices = () =>
    new Set(selected ? elementVertices(mesh, topology, selected) : []);
  /** Each marker's position, tint and whether it shows (in Vertex mode, all; else the selection's). */
  const paintMarkers = (only?: readonly number[]) => {
    if (!markers) {
      return;
    }
    const chosen = selectedVertices();
    const hovered = hover?.kind === "vertex" ? hover.index : -1;
    for (const v of only ??
      Array.from({ length: vertexCount(mesh) }, (_, i) => i)) {
      world.setInstance(markers.draw, v, {
        matrix: markerMatrix(vertexAt(mesh, v), sizes.marker),
        visible: mode === "vertex" || chosen.has(v),
        tint: chosen.has(v)
          ? COLORS.select
          : v === hovered
            ? COLORS.hover
            : COLORS.marker,
      });
    }
  };
  /** Edge `e`'s highlight bar, or hidden for a degenerate edge. */
  const edgeBar = (e: number) => {
    const [a, b] = topology.edges[e]!;
    const matrix = barMatrix(vertexAt(mesh, a), vertexAt(mesh, b), sizes.bar);
    return matrix ? { matrix, visible: true } : { visible: false };
  };
  const paintBars = () => {
    if (!bars) {
      return;
    }
    const slots = [hover, selected] as const;
    slots.forEach((element, i) => {
      const on =
        element?.kind === "edge" && !(i === 0 && same(hover, selected));
      world.setInstance(
        bars!.draw,
        i,
        on ? edgeBar(element.index) : { visible: false },
      );
    });
  };
  /** A face's highlight: a tinted copy just over it. The bytes it took. */
  const paintFaces = (): number => {
    let bytes = 0;
    const want = {
      hoverFace:
        hover?.kind === "face" && !same(hover, selected)
          ? hover.index
          : undefined,
      selectFace: selected?.kind === "face" ? selected.index : undefined,
    };
    for (const key of ["hoverFace", "selectFace"] as const) {
      dropPart(parts[key]);
      parts[key] = undefined;
      const f = want[key];
      if (f !== undefined) {
        const data = facesData(mesh, [f], sizes.lift);
        parts[key] = addPart(data, {
          color: key === "hoverFace" ? COLORS.hover : COLORS.select,
          doubleSided: true,
          name: key === "hoverFace" ? "hovered face" : "selected face",
          id: key,
        });
        bytes += meshBytes(data);
      }
    }
    return bytes;
  };
  const paintHighlights = () => {
    paintMarkers();
    paintBars();
    paintFaces();
    refreshSelection();
    refreshStatus();
  };

  // --------------------------------------------------------------- loading
  const load = (name: ShapeName) => {
    shape = name;
    mesh = SHAPES[name].make();
    topology = topologyOf(mesh);
    original = mesh.positions.slice();
    history.clear();
    hover = undefined;
    selected = undefined;
    enginePick = undefined;
    const { min, max } = boundsOf(mesh);
    const size = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    // Markers and bars from the mean edge: big enough to see and hit, never touching on a dense mesh.
    const edge =
      topology.edges.reduce(
        (sum, [a, b]) =>
          sum +
          Math.hypot(
            ...vertexAt(mesh, a).map((c, k) => c - vertexAt(mesh, b)[k]!),
          ),
        0,
      ) / topology.edges.length;
    sizes = {
      marker: edge * 0.13,
      bar: edge * 0.06,
      lift: size * 0.0015,
      span: size,
    };
    buildWhole();
    buildMarkers();
    paintHighlights();
    refreshEdit();
    const center: V3 = [
      (min[0] + max[0]) / 2,
      (min[1] + max[1]) / 2,
      (min[2] + max[2]) / 2,
    ];
    const portrait = Math.max(
      1,
      viewer.canvas.clientHeight / Math.max(1, viewer.canvas.clientWidth),
    );
    viewer.zoomTo(
      // A portrait view (a phone's) frames by its width: the mesh stays whole.
      { center: ecef(center), radius: size * 0.62 * portrait },
      35 * DEG,
      -28 * DEG,
    );
  };

  // ------------------------------------------------------------ the drag
  /** A press on an element, before it moved far enough to be a drag. */
  let armed:
    { element: MeshElement; x: number; y: number; pointer: number } | undefined;
  let drag:
    | {
        element: MeshElement;
        session: Drag;
        cost: DragCost;
        split?: Split;
        /** The latest pointer and axis, applied at the next tick. */
        x: number;
        y: number;
        axis: DragAxis;
        dirty: boolean;
        /** Along the normal, seen nearly end-on: holding still (`PARALLEL_LIMIT`). */
        held: boolean;
      }
    | undefined;
  /** The latest drag's measurements, kept for the panel after it ends. */
  let lastCost: DragCost | undefined;
  let lastFrames = engine.stats.framesRendered;
  /** Rendered ticks in which the page gave the engine no geometry, for comparison. */
  const baseline = new Baseline();

  const beginDrag = (
    element: MeshElement,
    x: number,
    y: number,
    axis: DragAxis,
  ): typeof drag => {
    const r = rig();
    if (!r) {
      return undefined;
    }
    const vertices = elementVertices(mesh, topology, element);
    const session = new Drag(
      vertices,
      mesh,
      grabPoint(mesh, topology, r, element, x, y),
      elementNormal(mesh, topology, element),
      x,
      y,
      // However the camera looks, a drag goes no further than this.
      DRAG_LIMIT * sizes.span,
    );
    const cost = new DragCost(strategy, `Move ${describe(element)}`);
    drag = { element, session, cost, x, y, axis, dirty: false, held: false };
    lastCost = cost;
    if (strategy === "split") {
      const split = splitFor(mesh, topology, vertices);
      drag.split = split;
      const a = buildSplit(split, "static");
      const b = buildSplit(split, "live");
      cost.setupBytes += a.bytes + b.bytes;
      cost.setupMeshes += a.meshes + b.meshes;
    }
    view_.dataset.cursor = "grabbing";
    announce(`Moving ${describe(element)}`);
    refreshStatus();
    refreshCost();
    return drag;
  };

  /**
   * The drag's latest step, in a tick: new geometry for what moved. The
   * last step of a split drag only moves the vertices, since the whole mesh
   * is built next.
   */
  const applyDrag = (last = false) => {
    if (!drag?.dirty) {
      return;
    }
    drag.dirty = false;
    const r = rig();
    const offset = r && drag.session.offsetAt(r, drag.x, drag.y, drag.axis);
    drag.held = !offset && drag.axis === "normal";
    if (!offset) {
      refreshStatus();
      return;
    }
    if (last && drag.split) {
      drag.session.apply(mesh, offset);
      return;
    }
    const t0 = performance.now();
    drag.session.apply(mesh, offset);
    const built = drag.split ? buildSplit(drag.split, "live") : buildWhole();
    paintMarkers(drag.session.vertices);
    paintBars();
    const faceBytes = paintFaces();
    drag.cost.edit(
      built.meshes + (faceBytes > 0 ? 1 : 0),
      built.bytes + faceBytes,
      performance.now() - t0,
    );
    refreshStatus();
  };

  const endDrag = () => {
    if (!drag) {
      return;
    }
    const { session, cost, split, element } = drag;
    applyDrag(true);
    if (split) {
      const built = buildWhole();
      cost.setupBytes += built.bytes;
      cost.setupMeshes += built.meshes;
    }
    const moved = commitDrag(
      history,
      mesh,
      session,
      `Move ${describe(element)}`,
    );
    announce(
      moved
        ? `Moved ${describe(element)} ${m(Math.hypot(...session.offset))} m`
        : `${capital(describe(element))} didn't move`,
    );
    drag = undefined;
    view_.dataset.cursor = hover ? "pointer" : "";
    paintHighlights();
    refreshEdit();
    refreshCost();
  };

  /** Escape during a drag: everything back where it started, and no undo step. */
  const cancelDrag = () => {
    if (!drag) {
      return;
    }
    const { session, cost, element } = drag;
    session.apply(mesh, [0, 0, 0]);
    drag = undefined;
    const built = buildWhole();
    cost.setupBytes += built.bytes;
    cost.setupMeshes += built.meshes;
    announce(`Canceled: ${describe(element)} is back where it was`);
    view_.dataset.cursor = hover ? "pointer" : "";
    paintHighlights();
    refreshEdit();
    refreshCost();
  };

  /** Moves the selection by `offset` at once (a nudge): one undo step. */
  const nudge = (offset: V3, words: string) => {
    if (!selected || drag) {
      return;
    }
    const vertices = elementVertices(mesh, topology, selected);
    nudgeEdit(
      history,
      mesh,
      vertices,
      offset,
      `Nudge ${describe(selected)} ${words}`,
    );
    afterChange();
  };

  /** After an undo, redo, reset or nudge: the whole mesh again. */
  const afterChange = () => {
    buildWhole();
    paintHighlights();
    refreshEdit();
  };

  // ------------------------------------------------------- the engine's ticks
  scope.defer(
    engine.onTick(() => {
      applyDrag();
      return false;
    }),
  );
  scope.defer(
    engine.onAfterTick(() => {
      const stats = engine.stats;
      const rendered = stats.framesRendered !== lastFrames;
      lastFrames = stats.framesRendered;
      const work = counting ? stats.work : undefined;
      const edited = meshesThisTick > 0;
      meshesThisTick = 0;
      const cost = lastCost;
      const took =
        cost?.afterTick({
          rendered,
          tick: stats.tick,
          cpuMs: stats.lastCpuMs,
          work,
        }) ?? false;
      let changed = took;
      if (rendered && !took && !edited) {
        baseline.add(stats.tick, stats.lastCpuMs, work);
        changed = true;
      }
      const sample = engine.gpuSample;
      changed = (cost?.gpu(sample) ?? false) || changed;
      changed = baseline.gpu(sample) || changed;
      if (changed) {
        refreshCostSoon();
      }
    }),
  );

  // ---------------------------------------------------- pointer and keys
  const view_ = viewer.container;
  const style = el("style", { textContent: CSS });
  document.head.append(style);
  view_.classList.add("me-view");
  const previousTabIndex = view_.getAttribute("tabindex");
  if (previousTabIndex === null) {
    view_.tabIndex = 0;
  }
  view_.setAttribute(
    "aria-label",
    "Mesh view: hover and drag the mesh's elements",
  );
  // The status line follows the pointer, so it is for eyes only; a drag's
  // start and end are said once each, in a live region of their own.
  const status = el("div", { className: "me-status", ariaHidden: "true" });
  const announcer = el("div", {
    className: "me-visually-hidden",
    role: "status",
  });
  const announce = (text: string) => {
    announcer.textContent = text;
  };
  view_.append(status, announcer);
  scope.defer(() => {
    style.remove();
    status.remove();
    announcer.remove();
    view_.classList.remove("me-view");
    delete view_.dataset.cursor;
    view_.removeAttribute("aria-label");
    if (previousTabIndex === null) {
      view_.removeAttribute("tabindex");
    }
  });

  const pixel = (event: PointerEvent): [number, number] => {
    const rect = viewer.canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };
  const setHover = (next: MeshElement | undefined) => {
    if (same(next, hover)) {
      return;
    }
    const before = hover;
    hover = next;
    view_.dataset.cursor = next ? "pointer" : "";
    const touched = [before, next]
      .filter((e): e is MeshElement => e?.kind === "vertex")
      .map((e) => e.index);
    if (touched.length > 0) {
      paintMarkers(touched);
    }
    paintBars();
    paintFaces();
    refreshStatus();
  };
  const select = (
    next: MeshElement | undefined,
    picked?: { x: number; y: number },
  ) => {
    selected = next;
    enginePick = undefined;
    paintHighlights();
    if (next && picked) {
      enginePick = "asking…";
      refreshSelection();
      void viewer
        .pick(picked.x, picked.y)
        .then((hit) => {
          if (same(selected, next)) {
            enginePick = enginePickText(hit, next);
            refreshSelection();
          }
        })
        // A pick rejects with an AbortError when its engine is destroyed first.
        .catch(() => {});
    }
  };

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.target !== viewer.canvas || drag) {
      return;
    }
    const [x, y] = pixel(event);
    const r = rig();
    const element = r && hitTest(mesh, topology, r, x, y, mode);
    if (!element) {
      armed = undefined;
      clickStart = { x, y };
      return;
    }
    // A press on an element is the sample's: the orbit controls never see it.
    event.stopPropagation();
    event.preventDefault();
    viewer.canvas.setPointerCapture(event.pointerId);
    view_.focus({ preventScroll: true });
    armed = { element, x, y, pointer: event.pointerId };
    if (!same(selected, element)) {
      select(element, { x, y });
    }
  };
  /** A press away from the mesh: if it doesn't move, a click that clears the selection. */
  let clickStart: { x: number; y: number } | undefined;
  const onMove = (event: PointerEvent) => {
    const [x, y] = pixel(event);
    if (drag) {
      drag.x = x;
      drag.y = y;
      drag.axis = event.shiftKey ? "normal" : "screen";
      drag.dirty = true;
      engine.wake();
      return;
    }
    if (armed) {
      if (Math.hypot(x - armed.x, y - armed.y) >= DRAG_PIXELS) {
        const { element } = armed;
        armed = undefined;
        const started = beginDrag(
          element,
          x,
          y,
          event.shiftKey ? "normal" : "screen",
        );
        if (started) {
          started.dirty = true;
          engine.wake();
        }
      }
      return;
    }
    if (event.buttons !== 0 || event.target !== viewer.canvas) {
      return;
    }
    const r = rig();
    setHover(r && hitTest(mesh, topology, r, x, y, mode));
  };
  const onUp = (event: PointerEvent) => {
    if (drag) {
      const [x, y] = pixel(event);
      drag.x = x;
      drag.y = y;
      drag.dirty = true;
      endDrag();
    }
    armed = undefined;
    if (clickStart) {
      const [x, y] = pixel(event);
      if (
        Math.hypot(x - clickStart.x, y - clickStart.y) < DRAG_PIXELS &&
        selected
      ) {
        select(undefined);
      }
      clickStart = undefined;
    }
  };
  view_.addEventListener("pointerdown", onDown, { capture: true, signal });
  view_.addEventListener("pointermove", onMove, { signal });
  view_.addEventListener("pointerup", onUp, { signal });
  view_.addEventListener("pointercancel", onUp, { signal });
  view_.addEventListener(
    "pointerleave",
    () => {
      if (!drag) {
        setHover(undefined);
      }
    },
    { signal },
  );

  const step = (by: 1 | -1) => {
    const n = elementCount(mesh, topology, mode);
    const index =
      selected?.kind === mode
        ? (selected.index + by + n) % n
        : by > 0
          ? 0
          : n - 1;
    select({ kind: mode, index });
  };
  const NUDGES: Record<string, [V3, string]> = {
    ArrowRight: [[NUDGE, 0, 0], "east"],
    ArrowLeft: [[-NUDGE, 0, 0], "west"],
    ArrowUp: [[0, NUDGE, 0], "north"],
    ArrowDown: [[0, -NUDGE, 0], "south"],
    PageUp: [[0, 0, NUDGE], "up"],
    PageDown: [[0, 0, -NUDGE], "down"],
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.altKey) {
      return;
    }
    const command = event.ctrlKey || event.metaKey;
    const key = event.key;
    let done = true;
    if (command && key.toLowerCase() === "z") {
      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }
    } else if (command && key.toLowerCase() === "y") {
      redo();
    } else if (command) {
      done = false;
    } else if (key === "1" || key === "2" || key === "3") {
      setMode(MODES[Number(key) - 1]![0]);
    } else if (key === "Escape" && drag) {
      cancelDrag();
    } else if (key === "[" || key === "]") {
      if (!drag) {
        step(key === "]" ? 1 : -1);
      }
    } else if (key === "Escape" && selected) {
      select(undefined);
    } else if (key in NUDGES && selected) {
      const [offset, words] = NUDGES[key]!;
      nudge(offset, `${NUDGE.toFixed(1)} m ${words}`);
    } else if (key === "Shift" && drag) {
      drag.axis = "normal";
      drag.dirty = true;
      engine.wake();
    } else {
      done = false;
    }
    if (done) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  view_.addEventListener("keydown", onKey, { signal });
  window.addEventListener(
    "keyup",
    (event) => {
      if (event.key === "Shift" && drag) {
        drag.axis = "screen";
        drag.dirty = true;
        engine.wake();
      }
    },
    { signal },
  );

  // -------------------------------------------------------- the commands
  const undo = () => {
    if (drag || !history.undo(mesh)) {
      return;
    }
    afterChange();
  };
  const redo = () => {
    if (drag || !history.redo(mesh)) {
      return;
    }
    afterChange();
  };
  const reset = () => {
    if (drag) {
      return;
    }
    if (resetEdit(history, mesh, original)) {
      afterChange();
    }
  };
  const setMode = (next: ElementKind) => {
    if (next === mode || drag) {
      return;
    }
    mode = next;
    hover = undefined;
    if (selected?.kind !== mode) {
      selected = undefined;
      enginePick = undefined;
    }
    setParams({ mode: mode === "vertex" ? undefined : mode });
    paintHighlights();
    refreshMode();
  };

  // ------------------------------------------------------------ the panel
  const modeButtons = MODES.map(([kind, label, key]) =>
    el(
      "button",
      {
        type: "button",
        onclick: () => setMode(kind),
        title: `${label} mode (${key})`,
      },
      label,
      el("span", { className: "me-key", ariaHidden: "true" }, key),
    ),
  );
  const modeHint = el("p", { className: "me-hint" });
  const refreshMode = () => {
    modeButtons.forEach((b, i) =>
      b.setAttribute("aria-pressed", String(MODES[i]![0] === mode)),
    );
    modeHint.replaceChildren(
      `Hover ${article(MODE_NAMES[mode])} and drag it: it moves in the plane facing you. Hold `,
      el("kbd", {}, "Shift"),
      ` to move it along its normal instead.`,
    );
  };

  const selectionTitle = el("div", { className: "me-card-title" });
  const selectionTable = el("dl", { className: "me-table" });
  const selectionEmpty = el("p", { className: "me-hint" });
  const prevButton = el(
    "button",
    { type: "button", className: "me-btn", onclick: () => step(-1) },
    "Previous",
  );
  const nextButton = el(
    "button",
    { type: "button", className: "me-btn", onclick: () => step(1) },
    "Next",
  );
  prevButton.title = "Select the previous element of the mode ([)";
  nextButton.title = "Select the next element of the mode (])";
  const nudgeButtons = (
    [
      ["West", "ArrowLeft"],
      ["North", "ArrowUp"],
      ["Up", "PageUp"],
      ["East", "ArrowRight"],
      ["South", "ArrowDown"],
      ["Down", "PageDown"],
    ] as const
  ).map(([label, key]) =>
    el(
      "button",
      {
        type: "button",
        className: "me-btn",
        title: `Move the selection ${NUDGE.toFixed(1)} m ${label.toLowerCase()} (${key.replace("Arrow", "arrow ").replace("Page", "Page ")})`,
        onclick: (e: Event) => {
          if (!available(e)) {
            return;
          }
          const [offset, words] = NUDGES[key]!;
          nudge(offset, `${NUDGE.toFixed(1)} m ${words}`);
        },
      },
      `${label} ${NUDGE.toFixed(1)} m`,
    ),
  );
  const refreshSelection = () => {
    const rows: Array<[string, string]> = [];
    selectionEmpty.hidden = selected !== undefined;
    selectionTable.hidden = selected === undefined;
    if (selected) {
      selectionTitle.replaceChildren(
        swatch("select"),
        capital(describe(selected)),
      );
      const vertices = elementVertices(mesh, topology, selected);
      rows.push([
        selected.kind === "vertex" ? "At" : "Center",
        at(elementCenter(mesh, topology, selected)),
      ]);
      if (selected.kind !== "vertex") {
        // A cap's two dozen corners would crowd the card: their count and the ends.
        rows.push([
          "Vertices",
          vertices.length > 8
            ? `${vertices.length}: ${vertices.slice(0, 3).join(", ")} … ${vertices.at(-1)}`
            : vertices.join(", "),
        ]);
      }
      rows.push(["Engine's pick", enginePick ?? "not asked (keyboard)"]);
    } else {
      selectionTitle.replaceChildren("Nothing selected");
      selectionEmpty.textContent = `Click ${article(MODE_NAMES[mode])} in the view, or use Next.`;
    }
    selectionTable.replaceChildren(
      ...rows.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]),
    );
    for (const b of nudgeButtons) {
      setAvailable(b, selected !== undefined);
    }
  };

  const undoButton = el(
    "button",
    {
      type: "button",
      className: "me-btn",
      onclick: (e: Event) => available(e) && undo(),
    },
    "Undo",
  );
  const redoButton = el(
    "button",
    {
      type: "button",
      className: "me-btn",
      onclick: (e: Event) => available(e) && redo(),
    },
    "Redo",
  );
  const resetButton = el(
    "button",
    {
      type: "button",
      className: "me-btn",
      onclick: (e: Event) => available(e) && reset(),
    },
    "Reset",
  );
  resetButton.title =
    "Put every vertex back where the mesh was made (one undo step)";
  const shapeSelect = el(
    "select",
    { className: "me-select", id: "me-shape" },
    ...Object.entries(SHAPES).map(([value, s]) =>
      el("option", { value }, s.label),
    ),
  );
  shapeSelect.value = shape;
  shapeSelect.onchange = () => {
    if (isShapeName(shapeSelect.value) && !drag) {
      setParams({
        shape: shapeSelect.value === "box" ? undefined : shapeSelect.value,
      });
      load(shapeSelect.value);
    }
  };
  const meshFacts = el("p", { className: "me-hint" });
  const refreshEdit = () => {
    setAvailable(undoButton, history.canUndo);
    setAvailable(redoButton, history.canRedo);
    undoButton.title = history.nextUndo
      ? `Undo: ${history.nextUndo.label} (Ctrl+Z or ⌘Z)`
      : "Nothing to undo";
    redoButton.title = history.nextRedo
      ? `Redo: ${history.nextRedo.label} (Ctrl+Shift+Z or ⌘⇧Z)`
      : "Nothing to redo";
    setAvailable(
      resetButton,
      !mesh.positions.every((v, i) => v === original[i]),
    );
    meshFacts.textContent = `${vertexCount(mesh)} vertices, ${topology.edges.length} edges, ${mesh.faces.length} faces. Changing the mesh clears the undo history.`;
  };

  const strategyButtons = (["split", "whole"] as const).map((s) =>
    el(
      "button",
      { type: "button", onclick: () => setStrategy(s) },
      STRATEGY_LABELS[s],
    ),
  );
  const strategyHint = el("p", { className: "me-hint" });
  const setStrategy = (next: Strategy) => {
    if (drag) {
      return;
    }
    strategy = next;
    setParams({ feed: next === "split" ? undefined : next });
    refreshStrategy();
  };
  const refreshStrategy = () => {
    strategyButtons.forEach((b, i) =>
      b.setAttribute(
        "aria-pressed",
        String((["split", "whole"] as const)[i] === strategy),
      ),
    );
    strategyHint.textContent =
      strategy === "split"
        ? "A drag moves the faces and edges it touches into small draws of their own, and each tick rebuilds only those."
        : "Each tick of a drag replaces the whole mesh's draws.";
  };
  const costTitle = el("div", { className: "me-card-title" });
  const costTable = el("table", { className: "me-cost" });
  const costNote = el("p", { className: "me-hint" });
  const refreshCost = () => {
    const cost = lastCost ?? new DragCost(strategy, "");
    costTitle.textContent = lastCost
      ? `${cost.label} · ${STRATEGY_LABELS[cost.strategy]}${drag?.cost === cost ? " · dragging" : ""}`
      : "No drag yet";
    const head = el(
      "tr",
      {},
      el(
        "th",
        { scope: "col" },
        el("span", { className: "me-visually-hidden" }, "Measure"),
      ),
      el("th", { scope: "col" }, "This drag"),
      el("th", { scope: "col" }, "Ticks without an edit"),
    );
    costTable.replaceChildren(
      el("thead", {}, head),
      el(
        "tbody",
        {},
        ...cost
          .rows(baseline)
          .map(([k, d, b]) =>
            el(
              "tr",
              {},
              el("th", { scope: "row" }, k),
              el("td", {}, d),
              el("td", {}, b),
            ),
          ),
      ),
    );
    costNote.textContent = counting
      ? "Medians per tick. Geometry is what the page gave World.addMesh; writes, copies, buffers and times are the engine's own counts for the whole tick."
      : "Medians per tick. Geometry is what the page gave World.addMesh. This browser gives no WebGPU counters, so the engine's writes and copies can't be told.";
    if (!lastCost) {
      costNote.textContent = `Drag an element and this says what it cost, per tick it drew in. ${costNote.textContent} Orbit the view to fill the column of ticks without an edit.`;
    }
  };
  /** At most one table rebuild per animation frame. */
  let costFrame = 0;
  const refreshCostSoon = () => {
    if (costFrame === 0) {
      costFrame = requestAnimationFrame(() => {
        costFrame = 0;
        refreshCost();
      });
    }
  };
  scope.defer(() => cancelAnimationFrame(costFrame));

  const findings = el(
    "ul",
    { className: "me-findings" },
    el(
      "li",
      {},
      "An edit is a new mesh and a new draw: the engine has no call that writes into a mesh it holds.",
    ),
    el(
      "li",
      {},
      "The split, built from the public API, cuts what each tick hands the engine to the faces the drag touches.",
    ),
    el(
      "li",
      {},
      "Any tick that uploads geometry, however little, creates a 1 MiB staging buffer: compare the buffers created with and without an edit.",
    ),
    el(
      "li",
      {},
      "Hover, and edges, need the page's own copy of the mesh: the engine's pick names faces and markers only, a few ticks late.",
    ),
  );

  const section = (title: string, ...children: Node[]) =>
    el("section", {}, el("h3", {}, title), ...children);
  const root = el(
    "div",
    { className: "me-panel" },
    section(
      "Mode",
      el(
        "div",
        { className: "me-segmented", role: "group", ariaLabel: "Mode" },
        ...modeButtons,
      ),
      modeHint,
      el(
        "div",
        { className: "me-legend" },
        el("span", {}, swatch("hover"), "under the pointer"),
        el("span", {}, swatch("select"), "selected"),
      ),
    ),
    section(
      "Selection",
      el(
        "div",
        { className: "me-card", ariaLive: "polite" },
        selectionTitle,
        selectionEmpty,
        selectionTable,
      ),
      el("div", { className: "me-row" }, prevButton, nextButton),
      el(
        "div",
        {
          className: "me-nudge",
          role: "group",
          ariaLabel: "Move the selection",
        },
        ...nudgeButtons,
      ),
      el(
        "p",
        { className: "me-hint" },
        "With the view focused: ",
        el("kbd", {}, "["),
        " ",
        el("kbd", {}, "]"),
        " select, arrows and ",
        el("kbd", {}, "Page Up"),
        " ",
        el("kbd", {}, "Page Down"),
        " move, ",
        el("kbd", {}, "Esc"),
        " clears.",
      ),
    ),
    section(
      "Edit",
      el("div", { className: "me-row" }, undoButton, redoButton, resetButton),
      el(
        "label",
        { className: "me-field", htmlFor: "me-shape" },
        "Mesh",
        shapeSelect,
      ),
      meshFacts,
    ),
    section(
      "Feeding the engine",
      el(
        "div",
        {
          className: "me-segmented",
          role: "group",
          ariaLabel: "How a drag feeds the engine",
        },
        ...strategyButtons,
      ),
      strategyHint,
      el("div", { className: "me-card" }, costTitle, costTable),
      costNote,
    ),
    section("What it found", findings),
  );
  panel.append(root);
  scope.defer(() => root.remove());

  refreshMode();
  refreshStrategy();
  refreshCost();
  load(shape);

  function refreshStatus() {
    if (drag) {
      const d = Math.hypot(...drag.session.offset);
      status.textContent = drag.held
        ? `Holding ${describe(drag.element)} · you're looking along its normal: turn the view or let go of Shift`
        : `Moving ${describe(drag.element)} · ${m(d)} m ${drag.axis === "normal" ? "along its normal" : "in the plane facing you"}`;
    } else if (hover) {
      status.textContent = `${capital(describe(hover))} · drag to move, Shift for along its normal`;
    } else {
      status.textContent = "";
    }
  }

  return () => {
    drag = undefined;
    armed = undefined;
  };
}

/** What the engine's pick named, beside the page's own answer. */
function enginePickText(
  hit: PickResult | undefined,
  mine: MeshElement,
): string {
  if (!hit?.draw) {
    return "nothing (the sky)";
  }
  const feature = hit.key.kind === "content" ? hit.key.feature : undefined;
  const name = hit.name ?? "";
  if (name === "vertex markers" && feature !== undefined) {
    return mine.kind === "vertex" && feature === mine.index
      ? `vertex ${feature}, the same`
      : `vertex ${feature}, not the same`;
  }
  if (
    (name === "mesh faces" || name.endsWith(" face")) &&
    feature !== undefined
  ) {
    if (mine.kind === "face") {
      return feature === mine.index
        ? `face ${feature}, the same`
        : `face ${feature}, not the same`;
    }
    return mine.kind === "vertex"
      ? `face ${feature}, beside the vertex's marker`
      : `face ${feature}: an edge isn't a feature here`;
  }
  if (name === "edge highlight") {
    return "the edge's highlight bar";
  }
  return name ? `the ${name}` : "something else";
}
