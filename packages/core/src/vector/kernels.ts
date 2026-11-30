// The vector path's kernel interface (docs/design/vector-drawing.md, section
// 3.3; CS-261, V1): one shape for every kind of mark.
//
// Four stages per kind:
//
// 1. cull (compute, per view): the kind's records, then their items, into a
//    compacted list and the draw's indirect arguments;
// 2. style (in the other stages' shaders): the style's functions, which
//    write the reserved outputs (color, opacity, show, size, offset) and
//    the kind's extras, over the style group's uniforms;
// 3. expand (vertex): `vertex_index` to (item, corner);
// 4. cover (fragment): analytic coverage.
//
// Every kind's pipelines use the same four bind groups in the same places
// (`KIND_GROUPS`): the view's, the world's tables and arena, the kind's
// lists, and one for the style. The budget is storage buffers per stage,
// not groups: a kind's layouts are made through `kindPipelineLayout`, which
// records them, and test/vectorKernelBudget.test.ts counts every recorded
// stage against the `base` profile (docs/design/gpu-limits-and-capacities.md).

import {
  bindGroupLayoutEntries,
  countBindings,
  type StageCounts,
  type StageName,
} from "../gpu/limits.ts";
import { destroyGpu } from "../gpu/deferredDestroys.ts";
import {
  uniformLayout,
  writeUniform,
  type UniformDeclaration,
} from "../scene/uniforms.ts";

/** The kinds of mark the path draws. */
export const VECTOR_KINDS = ["point", "stroke", "fill", "glyph"] as const;
export type VectorKind = (typeof VECTOR_KINDS)[number];

/** The four stages, in the order they run. */
export const VECTOR_STAGES = ["cull", "style", "expand", "cover"] as const;
export type VectorStage = (typeof VECTOR_STAGES)[number];

/** The stages with a pipeline of their own; the style's functions go in theirs. */
export type PipelineStage = Exclude<VectorStage, "style">;

/** Where each shared bind group sits in a kind's pipeline layouts. */
export const KIND_GROUPS = {
  /** The view's block, lights and environment. */
  view: 0,
  /** The world's tables and arena: records, transforms, arguments. */
  world: 1,
  /** The kind's lists: its parameters, items, counts and targets. */
  lists: 2,
  /** The style's uniforms and resources (a custom shader's go here too). */
  style: 3,
} as const;

/** The shader stage a pipeline stage's bindings are counted in. */
export const STAGE_SHADER: Record<PipelineStage, StageName> = {
  cull: "compute",
  expand: "vertex",
  cover: "fragment",
};

/** One pipeline layout of a kind's stage, as the budget test counts it. */
export interface KindLayoutRecord {
  kind: VectorKind;
  stage: PipelineStage;
  label: string;
  /** Each group's entries, by group index. */
  groups: ReadonlyArray<ReadonlyArray<GPUBindGroupLayoutEntry>>;
  /** Whether the style group (`KIND_GROUPS.style`) is among them. */
  style: boolean;
}

const recorded = new WeakMap<GPUDevice, KindLayoutRecord[]>();

/**
 * A kind's pipeline layout for one stage, on the shared groups: `groups` by
 * their places (`KIND_GROUPS`; the style group may be left off where a
 * stage runs on the kind's defaults). It is recorded for the budget test.
 */
export function kindPipelineLayout(
  device: GPUDevice,
  kind: VectorKind,
  stage: PipelineStage | readonly PipelineStage[],
  groups: readonly GPUBindGroupLayout[],
  note = "",
): GPUPipelineLayout {
  const stages = typeof stage === "string" ? [stage] : [...stage];
  if (groups.length < 1 || groups.length > Object.keys(KIND_GROUPS).length) {
    throw new Error(
      `kindPipelineLayout: ${kind} ${stages.join("+")}: ${groups.length} bind groups; a kind uses the view's, the world's, its lists' and the style's.`,
    );
  }
  const label = `vector.${kind}.${stages.join("+")}${note ? ` (${note})` : ""}`;
  const layout = device.createPipelineLayout({
    label,
    bindGroupLayouts: [...groups],
  });
  const entries = groups.map((g) => bindGroupLayoutEntries(g) ?? []);
  let list = recorded.get(device);
  if (!list) {
    list = [];
    recorded.set(device, list);
  }
  for (const s of stages) {
    list.push({
      kind,
      stage: s,
      label,
      groups: entries,
      style: groups.length > KIND_GROUPS.style,
    });
  }
  return layout;
}

/** The kind layouts `device` has made (made through `kindPipelineLayout`). */
export function recordedKindLayouts(
  device: GPUDevice,
): readonly KindLayoutRecord[] {
  return recorded.get(device) ?? [];
}

/** A recorded layout's binding counts, by shader stage. */
export function kindStageCounts(
  record: KindLayoutRecord,
): Record<StageName, StageCounts> {
  return countBindings(record.groups);
}

/**
 * A kind's per-view cull as the world drives it (`World.setPointCuller`): it
 * runs in each view's cull pass with groups 0 to 2 set, and owns what its
 * style group holds.
 */
export interface KindCull {
  readonly kind: VectorKind;
  /** Encodes the cull in a view's cull pass over `x` by `y` workgroups. */
  encode(pass: GPUComputePassEncoder, x: number, y: number): void;
  /** Changes a style parameter (its uniform's name). */
  setUniform(name: string, value: number | ArrayLike<number>): void;
  destroy(): void;
}

/**
 * The style group every kind shares (`KIND_GROUPS.style`): a style's
 * parameters as one uniform buffer at binding 0, with its bind group and
 * layout. A custom shader's resources join it later, in the same group.
 */
export class StyleGroup {
  readonly layout: GPUBindGroupLayout;
  readonly group: GPUBindGroup;
  private readonly fields: ReturnType<typeof uniformLayout>;
  private readonly buffer: GPUBuffer;
  private readonly data: DataView;

  constructor(
    private readonly device: GPUDevice,
    options: {
      /** The style's parameters, by name; or `bytes`. */
      uniforms?: Record<string, UniformDeclaration>;
      /** A block the kind lays out itself, this many bytes (`write`). */
      bytes?: number;
      /** The shader stages that read it. */
      visibility: number;
      label: string;
      /** The layout another style group of the kind made, shared by its pipelines. */
      layout?: GPUBindGroupLayout;
    },
  ) {
    const declared = options.uniforms ?? {};
    this.fields = uniformLayout(declared);
    const bytes = Math.max(16, options.bytes ?? this.fields.bytes);
    this.buffer = device.createBuffer({
      label: `${options.label}.uniforms`,
      size: bytes,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.data = new DataView(new ArrayBuffer(bytes));
    for (const field of this.fields.fields) {
      const declaration = declared[field.name] as {
        value?: number | ArrayLike<number>;
      };
      writeUniform(this.data, field, declaration.value, false);
    }
    device.queue.writeBuffer(this.buffer, 0, this.data.buffer);
    this.layout =
      options.layout ??
      StyleGroup.layoutOf(device, options.visibility, options.label);
    this.group = device.createBindGroup({
      label: options.label,
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer: this.buffer } }],
    });
  }

  /** The style group's layout: one uniform buffer at binding 0. */
  static layoutOf(
    device: GPUDevice,
    visibility: number,
    label: string,
  ): GPUBindGroupLayout {
    return device.createBindGroupLayout({
      label,
      entries: [{ binding: 0, visibility, buffer: { type: "uniform" } }],
    });
  }

  /** Writes a block the kind laid out itself (the `bytes` option). */
  write(data: ArrayBufferView): void {
    this.device.queue.writeBuffer(
      this.buffer,
      0,
      data.buffer as ArrayBuffer,
      data.byteOffset,
      data.byteLength,
    );
  }

  /** The WGSL struct the style's uniforms are read through. */
  get struct(): string {
    return this.fields.fields.length
      ? `struct Uniforms { ${this.fields.fields.map((f) => `${f.name}: ${f.type}`).join(", ")} };`
      : "struct Uniforms { _unused: f32 };";
  }

  /** Changes a parameter (its uniform's name); false where there is none. */
  set(name: string, value: number | ArrayLike<number>): boolean {
    const field = this.fields.fields.find((f) => f.name === name);
    if (!field) {
      return false;
    }
    writeUniform(this.data, field, value, false);
    this.device.queue.writeBuffer(this.buffer, 0, this.data.buffer);
    return true;
  }

  destroy(): void {
    destroyGpu(this.buffer);
  }
}
