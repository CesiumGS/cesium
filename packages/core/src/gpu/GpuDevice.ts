// Symbol.dispose and DisposableStack where the browser lacks them (Safari).
import "../core/disposeShim.ts";
import { trackTextures } from "./textureTracking.ts";
import { Emitter } from "../core/Emitter.ts";
import { checkLayouts, requiredLimitsFor, type LimitsTier } from "./limits.ts";
import { describePipelineErrors } from "./pipelineErrors.ts";
import { probeResultsFor, type ProbeResults } from "./sampleRateProbe.ts";

/**
 * Optional WebGPU features, grouped by what they unlock. Every entry has a
 * fallback path; nothing here is required.
 */
const OPTIONAL_FEATURES: readonly GPUFeatureName[] = [
  "core-features-and-limits",
  "indirect-first-instance",
  "timestamp-query",
  "texture-compression-bc",
  "texture-compression-etc2",
  "texture-compression-astc",
  "shader-f16",
  "float32-filterable",
  "float32-blendable",
  "subgroups",
  "clip-distances",
  "dual-source-blending",
] as GPUFeatureName[];

export interface Capabilities {
  /** `firstInstance` in indirect draws is honored (else it is a silent no-op). */
  indirectFirstInstance: boolean;
  timestampQuery: boolean;
  subgroups: boolean;
  shaderF16: boolean;
  /** 32-bit float targets blend (translucency's moments; else 16-bit). */
  float32Blendable: boolean;
  textureCompression: { bc: boolean; etc2: boolean; astc: boolean };
}

/**
 * Everything observed about the device, close to the standard's names: the
 * features the device was granted (all of them, as WebGPU names them), the
 * limits tier, the adapter's info and the probe results. After a loss it
 * describes the replacement device.
 */
export interface DeviceFacts {
  renderer: "webgpu";
  /** Every feature the device was granted, sorted. */
  features: readonly GPUFeatureName[];
  limitsTier: LimitsTier;
  adapter: GpuAdapterInfo;
  /** Startup probe results (`unknown` where one hasn't run or errored). */
  probes: ProbeResults;
  canvasFormat: GPUTextureFormat;
  /** The persona the device is clamped toward (`Engine.create({ emulate })`), if any. */
  emulating?: string;
}

/**
 * A named synthetic device to clamp the real one toward
 * (`src/profile/personas.ts`): its features and limits tier, and its adapter.
 */
export interface DevicePersona {
  readonly name: string;
  readonly facts: DeviceFacts;
}

const TIER_ORDER: readonly LimitsTier[] = ["minimum", "base", "adapter"];

/** The lower of two limits tiers. */
const lowerTier = (a: LimitsTier, b: LimitsTier): LimitsTier =>
  TIER_ORDER.indexOf(a) <= TIER_ORDER.indexOf(b) ? a : b;

export interface GpuDeviceOptions {
  powerPreference?: GPUPowerPreference;
  /** Recreate the device automatically after an unexpected loss. Default true. */
  recoverFromLoss?: boolean;
  /**
   * Which limits the device gets (`gpu/limits.ts`, docs/design/gpu-limits-and-capacities.md). `base` (the
   * default): binding counts at the spec defaults, capacities at the
   * adapter's. `minimum`: everything at the spec defaults, to see what the
   * smallest device would. `adapter`: everything raised, for experiments.
   */
  limits?: LimitsTier;
}

export interface DeviceEvents {
  /** Fired after a device was lost and a replacement is ready. */
  restored: GPUDevice;
  lost: GPUDeviceLostInfo;
  error: GPUError;
  /**
   * Fired after a loss when no replacement follows: the device was lost
   * again within `RECOVERY_WINDOW_MS` of the last loss, or asking for a
   * replacement failed. Its message says which.
   */
  unrecovered: string;
}

/**
 * A device lost again within this many milliseconds of the last loss isn't
 * replaced: a stage that hangs the GPU on every tick would otherwise lose
 * replacement after replacement (docs/design/wgsl-input.md, section 4.5).
 */
const RECOVERY_WINDOW_MS = 60_000;

/** What the adapter says of itself (`GpuDevice.adapterInfo`). */
export interface GpuAdapterInfo {
  vendor: string;
  architecture: string;
  isFallbackAdapter: boolean;
}

/**
 * Owns the GPUDevice. Requires core WebGPU (compatibility mode is a
 * non-goal) and treats device loss as a normal event: when the browser drops
 * the device, a new one is created and `restored` fires so owners can rebuild
 * GPU resources from CPU-side sources.
 */
export class GpuDevice {
  readonly events = new Emitter<DeviceEvents>();
  readonly preferredCanvasFormat: GPUTextureFormat;
  private _device: GPUDevice;
  private _adapter: GPUAdapter;
  private _caps: Capabilities;
  private _destroyed = false;
  /** When the last loss was heard (`performance.now()`), for `RECOVERY_WINDOW_MS`. */
  private lastLoss: number | undefined;
  private infoFor: GPUAdapter | undefined;
  private info: GpuAdapterInfo | undefined;

  private constructor(
    adapter: GPUAdapter,
    device: GPUDevice,
    private readonly options: Required<GpuDeviceOptions>,
    private readonly persona: DevicePersona | undefined,
  ) {
    this._adapter = adapter;
    this._device = device;
    this._caps = capabilitiesOf(device);
    this.preferredCanvasFormat = navigator.gpu.getPreferredCanvasFormat();
    this.watch(device);
  }

  /**
   * Requests the device. With a `persona`, the device is clamped toward it:
   * it is asked only for the features both have, at the lower limits tier
   * of the two, and its facts carry the persona's adapter (which cost rules
   * read) and its name. Nothing is added that the real device lacks; the
   * probes and the canvas format stay the device's own.
   */
  static async create(
    options: GpuDeviceOptions = {},
    persona?: DevicePersona,
  ): Promise<GpuDevice> {
    const asked = options.limits ?? "base";
    const resolved: Required<GpuDeviceOptions> = {
      powerPreference: options.powerPreference ?? "high-performance",
      recoverFromLoss: options.recoverFromLoss ?? true,
      limits: persona ? lowerTier(asked, persona.facts.limitsTier) : asked,
    };
    const { adapter, device } = await requestDevice(
      resolved.powerPreference,
      resolved.limits,
      persona,
    );
    return new GpuDevice(adapter, device, resolved, persona);
  }

  get device(): GPUDevice {
    return this._device;
  }

  get adapter(): GPUAdapter {
    return this._adapter;
  }

  /** What glare's tiers go by: read once from the adapter (a new one on recovery). */
  get adapterInfo(): GpuAdapterInfo {
    if (this.infoFor !== this._adapter) {
      this.infoFor = this._adapter;
      const { info } = this._adapter;
      const fallback = (info as { isFallbackAdapter?: boolean })
        .isFallbackAdapter;
      this.info = {
        vendor: `${info.vendor}`,
        architecture: `${info.architecture}`,
        isFallbackAdapter: fallback === true,
      };
    }
    return this.info!;
  }

  /**
   * What was observed about the current device (see `DeviceFacts`). When
   * emulating, the adapter is the persona's and `emulating` names it.
   */
  get facts(): DeviceFacts {
    const persona = this.persona;
    return {
      renderer: "webgpu",
      features: [...this._device.features].sort() as GPUFeatureName[],
      limitsTier: this.options.limits,
      adapter: { ...(persona ? persona.facts.adapter : this.adapterInfo) },
      probes: probeResultsFor(this._device),
      canvasFormat: this.preferredCanvasFormat,
      ...(persona && { emulating: persona.name }),
    };
  }

  get caps(): Capabilities {
    return this._caps;
  }

  /** The limits tier the device was created with. */
  get limitsTier(): LimitsTier {
    return this.options.limits;
  }

  destroy(): void {
    this._destroyed = true;
    this._device.destroy();
  }

  [Symbol.dispose](): void {
    this.destroy();
  }

  private watch(device: GPUDevice): void {
    trackTextures(device);
    device.addEventListener("uncapturederror", (event) => {
      const error = (event as GPUUncapturedErrorEvent).error;
      // Listened to (the engine's EngineErrors): logged there, once each.
      if (!this.events.has("error")) {
        console.error(`[cesium/next] WebGPU error: ${error.message}`);
      }
      this.events.emit("error", error);
    });
    void device.lost.then(async (info) => {
      if (this._destroyed || info.reason === "destroyed") {
        return;
      }
      console.warn(`[cesium/next] WebGPU device lost: ${info.message}`);
      const at = performance.now();
      const again =
        this.lastLoss !== undefined && at - this.lastLoss < RECOVERY_WINDOW_MS;
      this.lastLoss = at;
      this.events.emit("lost", info);
      if (!this.options.recoverFromLoss) {
        return;
      }
      if (again) {
        this.events.emit(
          "unrecovered",
          `The GPU device was lost again within ${RECOVERY_WINDOW_MS / 1000} seconds of the last loss, so no replacement is asked for: nothing is drawn until the engine is made again.`,
        );
        return;
      }
      let made: { adapter: GPUAdapter; device: GPUDevice };
      try {
        made = await requestDevice(
          this.options.powerPreference,
          this.options.limits,
          this.persona,
        );
      } catch (error) {
        if (!this._destroyed) {
          this.events.emit(
            "unrecovered",
            `A replacement GPU device couldn't be made: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        return;
      }
      const { adapter, device: replacement } = made;
      // Destroyed while the replacement was asked for: it goes too.
      if (this._destroyed) {
        replacement.destroy();
        return;
      }
      this._adapter = adapter;
      this._device = replacement;
      this._caps = capabilitiesOf(replacement);
      this.watch(replacement);
      this.events.emit("restored", replacement);
    });
  }
}

async function requestDevice(
  powerPreference: GPUPowerPreference,
  tier: LimitsTier,
  persona: DevicePersona | undefined,
): Promise<{ adapter: GPUAdapter; device: GPUDevice }> {
  if (typeof navigator === "undefined" || !navigator.gpu) {
    throw new Error("WebGPU is not available in this browser.");
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference });
  if (!adapter) {
    throw new Error("No WebGPU adapter is available.");
  }
  // Emulating, only what the persona has too: the device really lacks the
  // rest, so the fallback paths run.
  const requiredFeatures = OPTIONAL_FEATURES.filter(
    (f) =>
      adapter.features.has(f) &&
      (!persona || persona.facts.features.includes(f)),
  );
  // Capacities at the adapter's values (vertex pulling and draw records live
  // in large storage buffers; imagery in array layers); binding counts at
  // the tier's, which for `base` means none raised (gpu/limits.ts).
  const device = await adapter.requestDevice({
    requiredFeatures,
    requiredLimits: requiredLimitsFor(tier, adapter.limits),
  });
  // Layouts over the limits fail here with a readable message.
  checkLayouts(device);
  // A rejected pipeline names itself, even where the browser gives no message.
  describePipelineErrors(device);
  return { adapter, device };
}

function capabilitiesOf(device: GPUDevice): Capabilities {
  const has = (name: string) => device.features.has(name as GPUFeatureName);
  return {
    indirectFirstInstance: has("indirect-first-instance"),
    timestampQuery: has("timestamp-query"),
    subgroups: has("subgroups"),
    shaderF16: has("shader-f16"),
    float32Blendable: has("float32-blendable"),
    textureCompression: {
      bc: has("texture-compression-bc"),
      etc2: has("texture-compression-etc2"),
      astc: has("texture-compression-astc"),
    },
  };
}
