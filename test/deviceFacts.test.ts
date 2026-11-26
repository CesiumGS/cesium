import { describe, expect, it } from "vitest";
import { GpuDevice } from "../packages/core/src/gpu/GpuDevice.ts";
import { storageWritesRunPerSample } from "../packages/core/src/gpu/sampleRateProbe.ts";
import { personas as profilePersonas } from "../packages/core/src/profile/personas.ts";
import { installPersona, personas, type PersonaName } from "./fakeGpu.ts";

const REQUESTED = 12;

describe("DeviceFacts", () => {
  for (const name of Object.keys(personas) as PersonaName[]) {
    it(`reports what ${name} granted, with its adapter info`, async () => {
      const persona = installPersona(name);
      const gpu = await GpuDevice.create({ recoverFromLoss: false });
      const facts = gpu.facts;
      expect(facts.features).toEqual([...persona.features].sort());
      expect(facts.adapter).toEqual(persona.info);
      expect(facts.canvasFormat).toBe(persona.canvasFormat);
      expect(facts.probes.storageWritesRunPerSample).toBe("unknown");
      gpu.destroy();
    });
  }

  it("reports all 12 requested features, not 6", async () => {
    installPersona("minimum-limits");
    const gpu = await GpuDevice.create({ recoverFromLoss: false });
    expect(gpu.facts.features).toHaveLength(REQUESTED);
    gpu.destroy();
  });

  it("carries isFallbackAdapter for the fallback persona", async () => {
    installPersona("swiftshader");
    const gpu = await GpuDevice.create({ recoverFromLoss: false });
    expect(gpu.facts.adapter.isFallbackAdapter).toBe(true);
    gpu.destroy();
  });

  it("records a probe that errors as unknown", async () => {
    installPersona("m2-chrome");
    const gpu = await GpuDevice.create({ recoverFromLoss: false });
    // The fake device can't map a readback: the probe errors.
    const device = gpu.device;
    Object.assign(device as object, {
      createRenderPipelineAsync: () => Promise.reject(new Error("no")),
    });
    expect(await storageWritesRunPerSample(device)).toBe(true);
    expect(gpu.facts.probes.storageWritesRunPerSample).toBe("unknown");
    gpu.destroy();
  });
});

describe("emulating a persona (`Engine.create({ emulate })`)", () => {
  const as = (name: keyof typeof profilePersonas) => ({
    name,
    facts: profilePersonas[name],
  });

  it("hides what the persona lacks, and names it", async () => {
    installPersona("m2-chrome");
    const gpu = await GpuDevice.create(
      { recoverFromLoss: false },
      as("intel-uhd-4k"),
    );
    const facts = gpu.facts;
    // Both have them: the M2 has no BC, the Intel GPU no ASTC or ETC2.
    expect(facts.features).toEqual(
      personas["m2-chrome"].features
        .filter((f) => personas["intel-uhd-4k"].features.includes(f))
        .sort(),
    );
    expect(facts.features).not.toContain("texture-compression-astc");
    expect(facts.emulating).toBe("intel-uhd-4k");
    // The persona's adapter, so its cost rules run; the device's own stays in adapterInfo.
    expect(facts.adapter).toEqual(profilePersonas["intel-uhd-4k"].adapter);
    expect(gpu.adapterInfo.vendor).toBe("apple");
    // The device itself was asked for no more (its caps follow).
    expect(gpu.caps.textureCompression.astc).toBe(false);
    gpu.destroy();
  });

  it("can only remove capabilities, never add them", async () => {
    installPersona("no-optional-features");
    const gpu = await GpuDevice.create(
      { recoverFromLoss: false, limits: "adapter" },
      as("minimum-limits"),
    );
    expect(gpu.facts.features).toEqual([]);
    // The lower limits tier of the two.
    expect(gpu.facts.limitsTier).toBe("minimum");
    expect(gpu.limitsTier).toBe("minimum");
    gpu.destroy();
  });

  it("keeps the asked limits tier when it is the lower", async () => {
    installPersona("m2-chrome");
    const gpu = await GpuDevice.create(
      { recoverFromLoss: false, limits: "minimum" },
      as("swiftshader"),
    );
    expect(gpu.facts.limitsTier).toBe("minimum");
    expect(gpu.facts.adapter.isFallbackAdapter).toBe(true);
    gpu.destroy();
  });

  it("is not there without one", async () => {
    installPersona("m2-chrome");
    const gpu = await GpuDevice.create({ recoverFromLoss: false });
    expect(gpu.facts.emulating).toBeUndefined();
    expect("emulating" in gpu.facts).toBe(false);
    gpu.destroy();
  });
});
