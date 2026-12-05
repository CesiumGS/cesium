import { engineFetch } from "../io/requestPath.ts";
import type { DeferredDestroys } from "../gpu/deferredDestroys.ts";
import type { MipGenerator } from "../gpu/MipGenerator.ts";
import type { CustomShader } from "./CustomShader.ts";
import {
  UNIFORM_BINDING,
  textureBinding,
  type TextureUniform,
} from "./uniforms.ts";

interface Texture {
  view: GPUTextureView;
  sampler: GPUSampler;
  texture?: GPUTexture;
  /** The declaration it was made from (a newer one replaces it). */
  from: TextureUniform;
}

interface Resources {
  buffer?: GPUBuffer;
  /** `shader.uniformVersion` the buffer holds. */
  written: number;
  textures: Map<string, Texture>;
  /** `shader.textureVersion` the textures were made from. */
  made: number;
  /** Changes when a texture does (bind groups are made again); never reused across resources. */
  version: number;
  /** Textures still loading: the shader reads white from them meanwhile. */
  loading: number;
  /** Stops listening to the shader's `setUniform`. */
  unsubscribe: () => void;
}

/**
 * Custom shaders' uniforms and textures on the device (uniforms.ts): per
 * shader a uniform buffer and its textures, bound in group 2 beside a
 * texture set's (`Pipelines.setLayout`). Written before frames (`flush`);
 * textures load in the background and read white meanwhile.
 */
export class ShaderBindings {
  private readonly resources = new Map<CustomShader, Resources>();
  /** Draws using each shader, in every world on the context. */
  private readonly users = new Map<CustomShader, number>();
  /**
   * Stops listening to each drawn shader's `enabled`: turning one on or off
   * records every world's bundles again (`generation`) and wakes the loop.
   */
  private readonly enabledWatch = new Map<CustomShader, () => void>();
  /** Shaders whose resources go when their last draw does (`releaseWhenUnused`). */
  private readonly releasing = new Set<CustomShader>();
  /**
   * The next resources version: never reused, so a group cached for
   * resources that were let go of is never taken for new ones.
   */
  private nextVersion = 1;
  private changed = false;
  /**
   * Destroyed with its context's device (a lost one, CS-1645): a world made
   * on that device that draws on takes and drops nothing here.
   */
  private destroyed = false;
  /** Bumped when any shader's textures change: worlds record again. */
  generation = 0;
  /** Wakes the engine's frame loop for a change (`RenderContext.wake`). */
  wake: () => void = () => {};

  constructor(
    private readonly device: GPUDevice,
    private readonly defaults: { whiteView: GPUTextureView },
    private readonly mips: MipGenerator,
    /** Where a release's buffer and textures go: destroyed after the tick's submit, or now. */
    private readonly destroys: DeferredDestroys,
  ) {}

  /**
   * The shader's entries for group 2 beside a texture set's, and a key
   * that changes when they do.
   */
  entries(shader: CustomShader): {
    entries: GPUBindGroupEntry[];
    version: number;
  } {
    const r = this.resourcesOf(shader);
    const entries: GPUBindGroupEntry[] = [];
    if (r.buffer) {
      entries.push({
        binding: UNIFORM_BINDING,
        resource: { buffer: r.buffer },
      });
    }
    shader.uniformLayout.textures.forEach((name, k) => {
      const texture = r.textures.get(name)!;
      entries.push(
        { binding: textureBinding(k), resource: texture.view },
        { binding: textureBinding(k) + 1, resource: texture.sampler },
      );
    });
    return { entries, version: r.version };
  }

  /**
   * Whether any of the shader's textures is still loading (its draws read
   * white from it): starts the shader's loads if they haven't.
   */
  pending(shader: CustomShader): boolean {
    return this.resourcesOf(shader).loading > 0;
  }

  /**
   * Writes changed uniform buffers and starts changed textures loading;
   * whether anything changed since the last call that consumed it
   * (frames then redraw).
   */
  flush(consume = true): boolean {
    for (const [shader, r] of this.resources) {
      if (r.buffer && r.written !== shader.uniformVersion) {
        this.device.queue.writeBuffer(r.buffer, 0, shader.uniformData);
        r.written = shader.uniformVersion;
        this.changed = true;
      }
      if (r.made !== shader.textureVersion) {
        r.made = shader.textureVersion;
        this.loadTextures(shader, r);
      }
    }
    const changed = this.changed;
    if (consume) {
      this.changed = false;
    }
    return changed;
  }

  /** A draw, in any world on the context, now draws with `shader`. */
  take(shader: CustomShader): void {
    if (this.destroyed) {
      return;
    }
    // Drawn again: a release asked for before is over.
    this.releasing.delete(shader);
    this.users.set(shader, (this.users.get(shader) ?? 0) + 1);
    if (!this.enabledWatch.has(shader)) {
      this.enabledWatch.set(
        shader,
        shader.onEnabledChange(() => {
          this.generation++;
          this.wake();
        }),
      );
    }
  }

  /** A draw no longer draws with `shader`: at its last, a release asked for happens. */
  drop(shader: CustomShader): void {
    if (this.destroyed) {
      return;
    }
    const left = (this.users.get(shader) ?? 0) - 1;
    if (left > 0) {
      this.users.set(shader, left);
      return;
    }
    this.users.delete(shader);
    this.enabledWatch.get(shader)?.();
    this.enabledWatch.delete(shader);
    if (this.releasing.has(shader)) {
      this.release(shader);
    }
  }

  /** The shaders some draw in a world on the context draws with. */
  drawn(): CustomShader[] {
    return [...this.users.keys()];
  }

  /** Draws using `shader` in every world on the context. */
  usersOf(shader: CustomShader): number {
    return this.users.get(shader) ?? 0;
  }

  /**
   * Lets go of `shader`'s resources once no draw in any world uses it: now
   * if none does, else when the last stops (a render feature's revoke).
   */
  releaseWhenUnused(shader: CustomShader): void {
    if (this.usersOf(shader) === 0) {
      this.release(shader);
    } else {
      this.releasing.add(shader);
    }
  }

  /**
   * Lets go of a shader's buffer and textures, and stops listening to it:
   * a later `setUniform` does no GPU work, and a texture still loading is
   * dropped when it lands. Every world's bundles are recorded again
   * (`generation`), and a group cached for these resources is never taken
   * again: drawing with the shader again makes resources, at a new
   * version, and groups anew.
   */
  release(shader: CustomShader): void {
    this.releasing.delete(shader);
    const r = this.resources.get(shader);
    if (!r) {
      return;
    }
    this.resources.delete(shader);
    this.generation++;
    r.unsubscribe();
    // A tick being recorded may bind them: they go after its submit.
    if (r.buffer) {
      this.destroys.destroy(r.buffer);
    }
    for (const t of r.textures.values()) {
      if (t.texture) {
        this.destroys.destroy(t.texture);
      }
    }
  }

  /** Whether the shader holds a buffer or textures on the device. */
  holds(shader: CustomShader): boolean {
    return this.resources.has(shader);
  }

  destroy(): void {
    this.destroyed = true;
    this.users.clear();
    this.releasing.clear();
    for (const stop of this.enabledWatch.values()) {
      stop();
    }
    this.enabledWatch.clear();
    for (const r of this.resources.values()) {
      r.unsubscribe();
      if (r.buffer) {
        this.destroys.destroy(r.buffer);
      }
      for (const t of r.textures.values()) {
        if (t.texture) {
          this.destroys.destroy(t.texture);
        }
      }
    }
    this.resources.clear();
  }

  private resourcesOf(shader: CustomShader): Resources {
    let r = this.resources.get(shader);
    if (r) {
      return r;
    }
    const { bytes } = shader.uniformLayout;
    r = {
      written: shader.uniformVersion,
      textures: new Map(),
      made: shader.textureVersion,
      version: this.nextVersion++,
      loading: 0,
      unsubscribe: () => {},
    };
    if (bytes > 0) {
      r.buffer = this.device.createBuffer({
        label: `${shader.label} uniforms`,
        size: bytes,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(r.buffer, 0, shader.uniformData);
    }
    this.resources.set(shader, r);
    // Changes reach the device before the next frame, which they request.
    r.unsubscribe = shader.onChange(() => {
      this.changed = true;
      this.wake();
    });
    this.loadTextures(shader, r);
    return r;
  }

  /** Textures whose declaration changed: white until each has loaded. */
  private loadTextures(shader: CustomShader, r: Resources): void {
    for (const [name, declaration] of shader.textures) {
      const current = r.textures.get(name);
      if (current?.from === declaration) {
        continue;
      }
      const sampler = this.device.createSampler({
        label: `${shader.label} ${name}Sampler`,
        addressModeU: declaration.clamp ? "clamp-to-edge" : "repeat",
        addressModeV: declaration.clamp ? "clamp-to-edge" : "repeat",
        magFilter: declaration.nearest ? "nearest" : "linear",
        minFilter: declaration.nearest ? "nearest" : "linear",
        mipmapFilter: declaration.nearest ? "nearest" : "linear",
      });
      if (!current) {
        r.textures.set(name, {
          view: this.defaults.whiteView,
          sampler,
          from: declaration,
        });
      } else {
        current.from = declaration;
      }
      r.loading++;
      void this.image(declaration.value).then(
        (image) => {
          r.loading--;
          if (this.resources.get(shader) !== r) {
            return; // released while it loaded: nothing is made for it
          }
          const latest = r.textures.get(name)!;
          if (latest.from !== declaration) {
            // Replaced while it loaded; bundles recorded now don't wait for this one.
            this.generation++;
            this.wake();
            return;
          }
          const texture = this.device.createTexture({
            label: `${shader.label} ${name}`,
            size: [image.width, image.height],
            format: "rgba8unorm",
            mipLevelCount:
              Math.floor(Math.log2(Math.max(image.width, image.height))) + 1,
            usage:
              GPUTextureUsage.TEXTURE_BINDING |
              GPUTextureUsage.COPY_DST |
              GPUTextureUsage.RENDER_ATTACHMENT,
          });
          this.device.queue.copyExternalImageToTexture(
            { source: image },
            { texture },
            [image.width, image.height],
          );
          this.mips.generate(texture);
          if (latest.texture) {
            this.destroys.destroy(latest.texture);
          }
          latest.texture = texture;
          latest.view = texture.createView();
          latest.sampler = sampler;
          r.version = this.nextVersion++;
          this.generation++;
          this.changed = true;
          this.wake();
        },
        (error: unknown) => {
          r.loading--;
          this.generation++;
          this.wake();
          console.error(
            `[cesium/next] ${shader.label}: texture ${name}: ${error instanceof Error ? error.message : String(error)}`,
          );
        },
      );
    }
  }

  private async image(
    source: TextureUniform["value"],
  ): Promise<Exclude<TextureUniform["value"], string>> {
    if (typeof source !== "string") {
      return source;
    }
    const response = await engineFetch(source, { kind: "asset" });
    if (!response.ok) {
      throw new Error(`texture request failed (HTTP ${response.status})`);
    }
    return createImageBitmap(await response.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
  }
}
