/**
 * A minimal frame graph. Passes declare the textures they read and write;
 * compiling culls passes whose results nobody consumes and computes each
 * transient texture's last use. Executing allocates transient textures at
 * first use and returns them to the pool after their last use, so later
 * passes (or later views in the same encoder) can alias them.
 *
 * A graph is built once and executed every frame: imported textures (the
 * canvas texture) are rebound with `setImported`, and the compiled pass list
 * is cached until the graph changes. Executing allocates nothing.
 *
 * Buffers are persistent and not tracked here; passes that only touch
 * buffers declare `sideEffect: true`.
 */

import { destroyGpu } from "../gpu/deferredDestroys.ts";

export interface TextureDesc {
  label?: string;
  format: GPUTextureFormat;
  width: number;
  height: number;
  /** Its depth: a 3D texture (unset, a 2D one). */
  depth?: number;
  sampleCount?: number;
  /** Mip levels (unset, one). `FrameGraph.mipView` gives a level's view. */
  mipLevelCount?: number;
  usage: GPUTextureUsageFlags;
}

export interface TextureHandle {
  readonly id: number;
  readonly name: string;
}

export interface TextureAllocator {
  /** `preferred`: the texture to give back if it's free (what this handle had last). */
  acquire(desc: TextureDesc, preferred?: GPUTexture): GPUTexture;
  release(desc: TextureDesc, texture: GPUTexture): void;
}

export interface PassSetup {
  reads?: TextureHandle[];
  writes?: TextureHandle[];
  /** Keep the pass even if nothing reads its outputs (buffer writes, readbacks). */
  sideEffect?: boolean;
}

export type ResolveView = (handle: TextureHandle) => GPUTextureView;

interface Resource {
  handle: TextureHandle;
  desc?: TextureDesc;
  imported?: GPUTextureView;
  texture?: GPUTexture;
  view?: GPUTextureView;
  /** What it had last tick: bind groups made for it stay good if it has it again. */
  last?: GPUTexture;
  lastUse: number;
}

interface Pass {
  name: string;
  setup: PassSetup;
  execute: (encoder: GPUCommandEncoder, resolve: ResolveView) => void;
  /** Transient resources whose last use is this pass (valid once compiled). */
  releases: Resource[];
}

/** Default views of pooled textures, created once per texture. */
const textureViews = new WeakMap<GPUTexture, GPUTextureView>();

function defaultView(texture: GPUTexture): GPUTextureView {
  let view = textureViews.get(texture);
  if (!view) {
    view = texture.createView();
    textureViews.set(texture, view);
  }
  return view;
}

/** Views of pooled textures' single mip levels, created once per level. */
const textureMipViews = new WeakMap<GPUTexture, GPUTextureView[]>();

export class FrameGraph {
  private readonly resources: Resource[] = [];
  private readonly passes: Pass[] = [];
  private live?: Pass[];

  constructor(private readonly allocator: TextureAllocator) {}

  createTexture(name: string, desc: TextureDesc): TextureHandle {
    const handle = { id: this.resources.length, name };
    this.resources.push({ handle, desc, lastUse: -1 });
    this.live = undefined;
    return handle;
  }

  /** An external texture (canvas, offscreen target). Writing it keeps a pass alive. */
  importTexture(name: string, view: GPUTextureView): TextureHandle {
    const handle = { id: this.resources.length, name };
    this.resources.push({ handle, imported: view, lastUse: -1 });
    this.live = undefined;
    return handle;
  }

  /** Rebinds an imported texture, e.g. to this frame's canvas texture. */
  setImported(handle: TextureHandle, view: GPUTextureView): void {
    this.resources[handle.id]!.imported = view;
  }

  addPass(
    name: string,
    setup: PassSetup,
    execute: (encoder: GPUCommandEncoder, resolve: ResolveView) => void,
  ): void {
    this.passes.push({ name, setup, execute, releases: [] });
    this.live = undefined;
  }

  /** Descriptions of the graph's transient textures. */
  transientDescs(): TextureDesc[] {
    return this.resources.flatMap((r) => (r.desc ? [r.desc] : []));
  }

  /** Names of the passes that would run, in order. */
  compile(): string[] {
    return this.compiled().map((pass) => pass.name);
  }

  execute(encoder: GPUCommandEncoder): void {
    const live = this.compiled();
    for (let i = 0; i < live.length; i++) {
      const pass = live[i]!;
      encoder.pushDebugGroup(pass.name);
      pass.execute(encoder, this.resolve);
      encoder.popDebugGroup();
      const releases = pass.releases;
      for (let r = 0; r < releases.length; r++) {
        const resource = releases[r]!;
        if (resource.texture) {
          this.allocator.release(resource.desc!, resource.texture);
          resource.texture = undefined;
          resource.view = undefined;
        }
      }
    }
  }

  /** The texture behind a handle, once resolved in this tick's execution. */
  texture(handle: TextureHandle): GPUTexture | undefined {
    return this.resources[handle.id]!.texture;
  }

  /**
   * A view of one mip level of a transient texture, acquiring it if this is
   * its first use in this tick's execution, as resolving a handle does.
   */
  mipView(handle: TextureHandle, level: number): GPUTextureView {
    this.resolve(handle);
    const texture = this.resources[handle.id]!.texture;
    if (!texture) {
      throw new Error(`${handle.name}: an imported texture has no mip views.`);
    }
    let views = textureMipViews.get(texture);
    if (!views) {
      views = [];
      textureMipViews.set(texture, views);
    }
    return (views[level] ??= texture.createView({
      baseMipLevel: level,
      mipLevelCount: 1,
    }));
  }

  private readonly resolve: ResolveView = (handle) => {
    const resource = this.resources[handle.id]!;
    if (resource.imported) {
      return resource.imported;
    }
    if (!resource.view) {
      resource.texture = this.allocator.acquire(resource.desc!, resource.last);
      resource.last = resource.texture;
      resource.view = defaultView(resource.texture);
    }
    return resource.view;
  };

  private compiled(): Pass[] {
    if (this.live) {
      return this.live;
    }
    const needed = new Set<number>();
    const consumed = new Set<number>();
    for (let i = this.passes.length - 1; i >= 0; i--) {
      const pass = this.passes[i]!;
      const writes = pass.setup.writes ?? [];
      const keep =
        pass.setup.sideEffect === true ||
        writes.some(
          (h) =>
            this.resources[h.id]!.imported !== undefined || consumed.has(h.id),
        );
      if (keep) {
        needed.add(i);
        for (const h of pass.setup.reads ?? []) {
          consumed.add(h.id);
        }
      }
    }
    const live = this.passes.filter((_, i) => needed.has(i));
    for (const resource of this.resources) {
      resource.lastUse = -1;
    }
    live.forEach((pass, index) => {
      pass.releases.length = 0;
      for (const handle of [
        ...(pass.setup.reads ?? []),
        ...(pass.setup.writes ?? []),
      ]) {
        this.resources[handle.id]!.lastUse = index;
      }
    });
    for (const resource of this.resources) {
      if (resource.desc && resource.lastUse >= 0) {
        live[resource.lastUse]!.releases.push(resource);
      }
    }
    this.live = live;
    return live;
  }
}

interface PoolEntry {
  readonly texture: GPUTexture;
  /** Approximate GPU bytes (samples included). */
  readonly bytes: number;
  idleSince: number;
}

const BYTES_PER_PIXEL: Partial<Record<GPUTextureFormat, number>> = {
  rgba16float: 8,
  rgba32float: 16,
  rg16uint: 4,
  r32uint: 4,
  r32float: 4,
  depth32float: 4,
  depth24plus: 4,
  "depth24plus-stencil8": 4,
};

function textureBytes(desc: TextureDesc): number {
  // Each level at least a pixel across (depth too, for a 3D texture).
  let texels = 0;
  for (let level = 0; level < (desc.mipLevelCount ?? 1); level++) {
    texels +=
      Math.max(desc.width >> level, 1) *
      Math.max(desc.height >> level, 1) *
      Math.max((desc.depth ?? 1) >> level, 1);
  }
  return texels * (BYTES_PER_PIXEL[desc.format] ?? 4) * (desc.sampleCount ?? 1);
}

interface PoolBucket {
  readonly key: string;
  readonly free: PoolEntry[];
}

/**
 * Pools transient textures across passes, views and frames. Textures unused
 * for `maxIdleFrames` frames are destroyed. Steady-state acquire/release
 * allocates nothing.
 */
export class TexturePool implements TextureAllocator {
  private readonly buckets = new Map<string, PoolBucket>();
  private readonly bucketList: PoolBucket[] = [];
  private readonly entries = new WeakMap<GPUTexture, PoolEntry>();
  private readonly keys = new WeakMap<TextureDesc, string>();
  private frame = 0;
  /** Bytes held by idle (free) textures. */
  private freeBytes = 0;
  /** Bytes of every live pooled texture, idle or in use. */
  private allocatedBytes = 0;
  private textureCount = 0;
  /** Peak bytes in use during the current and the last completed frame. */
  private peakInUse = 0;
  private lastPeakInUse = 0;

  /**
   * `maxFreeBytes` bounds idle memory: while views resize, every size seen
   * would otherwise stay resident for `maxIdleFrames` (hundreds of MB each
   * at full-window MSAA HDR).
   */
  constructor(
    private readonly device: GPUDevice,
    private readonly maxIdleFrames = 120,
    private readonly maxFreeBytes = 256 * 1024 * 1024,
  ) {}

  acquire(desc: TextureDesc, preferred?: GPUTexture): GPUTexture {
    const { free } = this.bucket(desc);
    // The same texture as last time, if it's free: two of one kind released in another
    // order than they were taken would otherwise swap every tick, and every bind group
    // holding them with them.
    let entry: PoolEntry | undefined;
    if (preferred) {
      for (let i = free.length - 1; i >= 0; i--) {
        if (free[i]!.texture === preferred) {
          entry = free[i];
          free[i] = free[free.length - 1]!;
          free.pop();
          break;
        }
      }
    }
    entry ??= free.pop();
    if (entry) {
      this.freeBytes -= entry.bytes;
      this.notePeak();
      return entry.texture;
    }
    const texture = this.device.createTexture({
      label: desc.label,
      format: desc.format,
      size: {
        width: desc.width,
        height: desc.height,
        depthOrArrayLayers: desc.depth ?? 1,
      },
      dimension: desc.depth === undefined ? "2d" : "3d",
      sampleCount: desc.sampleCount ?? 1,
      mipLevelCount: desc.mipLevelCount ?? 1,
      usage: desc.usage,
    });
    const bytes = textureBytes(desc);
    this.entries.set(texture, { texture, bytes, idleSince: this.frame });
    this.allocatedBytes += bytes;
    this.textureCount++;
    this.notePeak();
    return texture;
  }

  release(desc: TextureDesc, texture: GPUTexture): void {
    const entry = this.entries.get(texture)!;
    entry.idleSince = this.frame;
    this.bucket(desc).free.push(entry);
    this.freeBytes += entry.bytes;
  }

  /**
   * Destroys idle textures matching `desc` now, e.g. a view's targets at a
   * size it no longer has.
   */
  purge(desc: TextureDesc): void {
    const key = this.keyOf(desc);
    const bucket = this.buckets.get(key);
    if (!bucket) {
      return;
    }
    for (const entry of bucket.free) {
      this.destroyEntry(entry);
    }
    bucket.free.length = 0;
  }

  /** Destroys the longest-idle textures until under the idle budget. */
  private evictIdle(): void {
    const idle = this.bucketList
      .flatMap((bucket) => bucket.free.map((entry) => ({ bucket, entry })))
      .sort((a, b) => a.entry.idleSince - b.entry.idleSince);
    for (const { bucket, entry } of idle) {
      if (this.freeBytes <= this.maxFreeBytes) {
        break;
      }
      bucket.free.splice(bucket.free.indexOf(entry), 1);
      this.destroyEntry(entry);
    }
  }

  /**
   * Render-target memory: the last frame's working set (peak in use),
   * everything resident (in use or idle), and the idle budget.
   */
  get stats(): {
    textures: number;
    workingSetBytes: number;
    residentBytes: number;
    idleBudget: number;
  } {
    return {
      textures: this.textureCount,
      workingSetBytes: this.lastPeakInUse,
      residentBytes: this.allocatedBytes,
      idleBudget: this.maxFreeBytes,
    };
  }

  private notePeak(): void {
    this.peakInUse = Math.max(
      this.peakInUse,
      this.allocatedBytes - this.freeBytes,
    );
  }

  private destroyEntry(entry: PoolEntry): void {
    destroyGpu(entry.texture);
    this.freeBytes -= entry.bytes;
    this.allocatedBytes -= entry.bytes;
    this.textureCount--;
  }

  /** Call after the frame's commands are submitted. */
  endFrame(): void {
    this.frame++;
    this.lastPeakInUse = this.peakInUse;
    this.peakInUse = 0;
    // Released textures may still be referenced by commands encoded this
    // frame, so idle-budget eviction waits until after submit.
    if (this.freeBytes > this.maxFreeBytes) {
      this.evictIdle();
    }
    // Staleness only needs a coarse check.
    if (this.frame % 30 !== 0) {
      return;
    }
    let emptied = false;
    for (let b = 0; b < this.bucketList.length; b++) {
      const free = this.bucketList[b]!.free;
      let kept = 0;
      for (let i = 0; i < free.length; i++) {
        const entry = free[i]!;
        if (this.frame - entry.idleSince > this.maxIdleFrames) {
          this.destroyEntry(entry);
        } else {
          free[kept++] = entry;
        }
      }
      if (kept !== free.length) {
        free.length = kept;
        emptied ||= kept === 0;
      }
    }
    if (emptied) {
      for (let b = this.bucketList.length - 1; b >= 0; b--) {
        const bucket = this.bucketList[b]!;
        if (bucket.free.length === 0) {
          this.bucketList.splice(b, 1);
          this.buckets.delete(bucket.key);
        }
      }
    }
  }

  destroy(): void {
    for (const bucket of this.bucketList) {
      for (const entry of bucket.free) {
        destroyGpu(entry.texture);
      }
    }
    this.buckets.clear();
    this.bucketList.length = 0;
  }

  private keyOf(desc: TextureDesc): string {
    let key = this.keys.get(desc);
    if (key === undefined) {
      key = `${desc.format}|${desc.width}x${desc.height}x${desc.depth ?? 0}|${desc.sampleCount ?? 1}|${desc.mipLevelCount ?? 1}|${desc.usage}`;
      this.keys.set(desc, key);
    }
    return key;
  }

  private bucket(desc: TextureDesc): PoolBucket {
    const key = this.keyOf(desc);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { key, free: [] };
      this.buckets.set(key, bucket);
      this.bucketList.push(bucket);
    }
    return bucket;
  }
}
