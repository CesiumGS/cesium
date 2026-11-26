// The inspector's Profile section (CS-27): the snapshot a 2.0 engine gives it
// (packages/ui/src/inspectProfile.ts), from the resolver over the personas;
// support notices sorted into Problems' warnings and notes by core's own
// rule; and the section's layout, which never depends on its values.
import { describe, expect, it } from "vitest";
import { noticeAction } from "../packages/core/src/profile/notices.ts";
import {
  personas,
  webgl2Personas,
} from "../packages/core/src/profile/personas.ts";
import { resolve } from "../packages/core/src/profile/resolve.ts";
import { support } from "../packages/core/src/profile/support.ts";
import type {
  Facts,
  Importance,
  Look,
  Notice,
} from "../packages/core/src/profile/types.ts";
import type { EngineError } from "../packages/core/src/gpu/EngineErrors.ts";
import {
  WEBGPU_FEATURES,
  noticeWarns,
  parsePath,
  problemLists,
  profileSnapshot,
} from "../packages/ui/src/inspectProfile.ts";
import {
  profileHtml,
  renderSections,
  summaryHtml,
} from "../packages/ui/src/inspector.ts";
import type { InspectorSnapshot } from "../packages/ui/src/inspectable.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import {
  cameraGlare,
  cameraObserver,
} from "../packages/core/src/scene/observer.ts";
import { installPersona } from "./fakeGpu.ts";

const CONTEXT = { pixels: 1920 * 1080, altitudeKm: 10 };

function snapshotOf(
  facts: Facts,
  look: Look = {},
  context = CONTEXT,
): ReturnType<typeof profileSnapshot> {
  const effective = resolve({ facts, look, fidelity: "auto", context });
  return profileSnapshot({
    facts,
    support: support(facts),
    effective,
    thread: "main",
  });
}

/** Tags and class lists, in order, with open and close marks: the skeleton. */
function skeleton(html: string | undefined): string[] {
  const out: string[] = [];
  for (const m of (html ?? "").matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const cls = /\sclass="([^"]*)"/.exec(m[3]!)?.[1] ?? "";
    out.push(m[1] ? `/${m[2]}` : `${m[2]}.${cls.trim().replace(/\s+/g, ".")}`);
  }
  return out;
}

describe("the profile snapshot", () => {
  it("has a slot for every optional feature the engine asks for", () => {
    // minimum-limits is granted every one the engine requests.
    expect([...WEBGPU_FEATURES].sort()).toEqual(
      [...personas["minimum-limits"].features].sort(),
    );
    const p = snapshotOf(personas["m2-chrome"]);
    expect(p.facts.features.map((f) => f.name)).toEqual([...WEBGPU_FEATURES]);
    expect(p.facts.features.filter((f) => !f.on).map((f) => f.name)).toEqual([
      "clip-distances",
      "dual-source-blending",
      "texture-compression-bc",
    ]);
  });

  it("reads the device's facts, under WebGPU's names", () => {
    const p = snapshotOf(personas.swiftshader);
    expect(p.renderer).toBe("WebGPU");
    expect(p.thread).toBe("main");
    expect(p.fidelity).toBe("auto");
    expect(p.emulating).toBeUndefined();
    expect(p.facts.adapter).toBe("google swiftshader");
    expect(p.facts.rows).toEqual([
      ["Fallback adapter", "yes"],
      ["Limits tier", "base"],
      ["Storage writes", "once a pixel"],
      ["Canvas format", "rgba8unorm"],
    ]);
  });

  it("names the persona when emulating", () => {
    const p = snapshotOf({
      ...personas["intel-uhd-4k"],
      emulating: "intel-uhd-4k",
    });
    expect(p.emulating).toBe("intel-uhd-4k");
  });

  it("splits each path into its name, choice and reason", () => {
    const p = snapshotOf(personas["no-optional-features"]);
    expect(p.paths.map((x) => x.name)).toEqual([
      "starSubmission",
      "textureTranscode",
      "translucencyLists",
      "gpuTiming",
      "routeCenters",
    ]);
    expect(p.paths.find((x) => x.name === "gpuTiming")).toEqual({
      name: "gpuTiming",
      choice: "unavailable",
      reason: "without timestamp-query the GPU's time can't be measured",
    });
    expect(parsePath("odd")).toEqual({ name: "odd", choice: "", reason: "" });
    expect(parsePath("a: b c")).toEqual({
      name: "a",
      choice: "b c",
      reason: "",
    });
  });

  it("gives every feature in the catalog a row: asked, given and the rule that decided it", () => {
    const p = snapshotOf(personas.swiftshader, { glare: true });
    expect(p.features.map((f) => f.name)).toEqual([
      "glare",
      "shadows",
      "ambientOcclusion",
      "translucency",
      "fxaa",
      "resolution",
      "msaa",
      "aerialPerspective",
      "sunDisk",
      "cityLights",
      "lodTransitions",
      "normals",
    ]);
    const glare = p.features.find((f) => f.name === "glare")!;
    expect(glare).toMatchObject({
      importance: "extra",
      asked: "on",
      given: "off",
      lowered: true,
      why: "glare.fallbackAdapter",
      ruled: true,
      estimated: true,
    });
    expect(glare.trail).toContain("this GPU is a software fallback");
    expect(glare.trail).toContain("Intel and the rest estimated");
    expect(glare.trail).toContain("Notice: dropped.");
  });

  it("says when no rule decided, and shows the rank rule that ordered the steps", () => {
    const p = snapshotOf(personas["m2-chrome"], { glare: true });
    const glare = p.features.find((f) => f.name === "glare")!;
    expect(glare).toMatchObject({
      given: "full",
      lowered: false,
      why: "no rule matched",
      ruled: false,
      estimated: false,
    });
    expect(glare.trail).toContain("No rule matched");
    const aerial = p.features.find((f) => f.name === "aerialPerspective")!;
    expect(aerial).toMatchObject({
      given: "march",
      why: "aerialPerspective.rank.march",
      ruled: true,
    });
    // Off in the look: "off", and nothing decided it but the look.
    expect(p.features.find((f) => f.name === "fxaa")).toMatchObject({
      asked: "off",
      given: "off",
      lowered: false,
    });
  });

  it("marks a pinned step that can't run", () => {
    const p = snapshotOf(personas["no-float32-blendable"], {
      translucency: "moments32",
    });
    expect(p.features.find((f) => f.name === "translucency")).toMatchObject({
      asked: "moments32",
      given: "moments16",
      lowered: true,
      why: "translucency.moments32.blendable",
    });
  });

  it("reads a WebGL 2 device's facts under WebGL's names", () => {
    const p = snapshotOf({
      ...webgl2Personas["webgl2-basic"],
      emulating: "webgl2-basic",
    });
    expect(p.renderer).toBe("WebGL 2");
    expect(p.emulating).toBe("webgl2-basic");
    expect(p.facts.rows.map(([k]) => k)).toEqual([
      "Backend",
      "Software renderer",
      "Performance caveat",
    ]);
    expect(p.facts.features.filter((f) => f.on).map((f) => f.name)).toEqual([
      "EXT_color_buffer_float",
    ]);
  });
});

describe("support notices in Problems", () => {
  const notice = (kind: Notice["kind"]): Notice => ({
    kind,
    feature: "shadows",
    asked: "full",
    given: "off",
    rule: "shadows.rule",
    reason: "a reason",
  });

  it("warn exactly where core's rule warns", () => {
    const kinds: Notice["kind"][] = [
      "stepped",
      "dropped",
      "unmet",
      "unsupported",
      "limited",
    ];
    const levels: Importance[] = ["essential", "preferred", "extra"];
    for (const kind of kinds) {
      for (const importance of levels) {
        for (const layer of ["view", "catalog"] as const) {
          const feature = {
            importance,
            because: [{ rule: "x", layer, text: "", applied: true }],
          };
          expect(
            noticeWarns(notice(kind), feature),
            `${kind} ${importance} ${layer}`,
          ).toBe(noticeAction(notice(kind), feature).warns);
        }
      }
    }
  });

  it("are warnings or notes; every other error stays an error, newest first", () => {
    const error = (
      kind: EngineError["kind"],
      message: string,
      n?: Notice,
    ): EngineError => ({
      kind,
      message,
      ...(n && { notice: n }),
      count: 1,
      first: 0,
      last: 0,
    });
    const effective = resolve({
      facts: personas.swiftshader,
      look: { glare: true },
      fidelity: "auto",
      context: CONTEXT,
    });
    const lists = problemLists(
      [
        error("shader", "broken"),
        error("support", "glare dropped", effective.notices[0]),
        { ...error("support", "shadows limited", notice("limited")), count: 3 },
      ],
      effective,
    );
    expect(lists).toEqual({
      errors: ["shader: broken"],
      warnings: ["support: shadows limited (×3)"],
      notes: ["support: glare dropped"],
    });
  });

  it("show notes in Problems, which don't count as problems in the header", () => {
    const snap: InspectorSnapshot = {
      state: "settled",
      problems: { errors: [], warnings: [], notes: ["support: glare dropped"] },
    };
    const html = renderSections({
      snap,
      frame: {
        n: 0,
        valid: 0,
        times: [],
        cpu: [],
        fps: [],
        passes: new Map(),
        order: [],
        untimed: [],
        inFrame: [],
        between: [],
      },
      slow: { n: 0, valid: 0, times: [], series: {} as never },
    }).problems;
    expect(html).toContain("Note");
    expect(html).toContain("glare dropped");
    expect(summaryHtml(snap, true)).toContain('data-on="0"></span>');
  });
});

describe("the Profile section's layout", () => {
  it("is the same whatever the values", () => {
    const plain = profileHtml(snapshotOf(personas["m2-chrome"]));
    const busy = profileHtml(
      snapshotOf(
        { ...personas.swiftshader, emulating: "swiftshader" },
        { glare: true, translucency: "exact", fxaa: true },
        { pixels: 5000 * 5000, altitudeKm: 2000 },
      ),
    );
    expect(skeleton(busy)).toEqual(skeleton(plain));
    expect(skeleton(plain).length).toBeGreaterThan(100);
  });

  it("has every importance group, a row for each feature and an i for each trail", () => {
    const html = profileHtml(snapshotOf(personas["m2-chrome"]));
    for (const group of ["Essential", "Preferred", "Extra"]) {
      expect(html).toContain(`>${group}</th>`);
    }
    expect(html).toContain("Ambient occlusion");
    expect(html.match(/data-focus="profile-[a-zA-Z]+"/g)!.length).toBe(12);
    // No prose in the live panel: the trails are behind the "i".
    expect(html).not.toContain("<td>this GPU");
  });

  it("puts the persona in the header, first, and keeps the header's segments", () => {
    const at = (emulating?: string): InspectorSnapshot => ({
      state: "settled",
      profile: {
        ...snapshotOf(personas["m2-chrome"]),
        ...(emulating && { emulating }),
      },
    });
    for (const expanded of [false, true]) {
      const on = summaryHtml(at("intel-uhd-4k"), expanded);
      const off = summaryHtml(at(), expanded);
      expect(
        on.startsWith('<span class="ci-chip ci-emuchip" data-on="1"'),
      ).toBe(true);
      expect(on).toContain("emulating intel-uhd-4k");
      expect(skeleton(on)).toEqual(skeleton(off));
    }
  });
});

describe("an engine emulating a persona, in the inspector", () => {
  it("runs the persona's device, and the inspector says so", async () => {
    // The real device is an M2; the engine emulates a software fallback.
    installPersona("m2-chrome");
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const { engineSnapshot } = await import("../packages/ui/src/engine.ts");
    const engine = await Engine.create({
      emulate: "swiftshader",
      warnings: false,
    });
    engine.stop();
    expect(engine.choice).toMatchObject({
      renderer: "webgpu",
      reason: "emulating swiftshader",
      emulating: "swiftshader",
    });
    const facts = engine.device.facts;
    expect(facts.renderer === "webgpu" && facts.features).not.toContain(
      "timestamp-query",
    );
    expect(facts.emulating).toBe("swiftshader");
    const view = engine.addView({
      target: new OffscreenTarget(512, 256),
      world: engine.createWorld(),
      observer: { ...cameraObserver({ ev100: 15 }), glare: cameraGlare() },
    });
    // The persona's fallback adapter turns glare off, as on the real one.
    expect(view.effective.features["glare"]!.given).toBe("off");
    const snap = engineSnapshot(engine, { tilesets: () => [] });
    expect(snap.profile).toMatchObject({
      renderer: "WebGPU",
      emulating: "swiftshader",
    });
    expect(snap.profile!.facts.adapter).toBe("google swiftshader");
    expect(snap.problems?.notes?.join()).toMatch(/glare dropped/);
    expect(summaryHtml(snap, false)).toContain("emulating swiftshader");
    expect(profileHtml(snap.profile!)).toContain("(persona)");
    engine.destroy();
  });
});
