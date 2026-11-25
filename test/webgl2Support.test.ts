// The WebGL 2 renderer's support report and rules
// (docs/superpowers/plans/2026-11-13-engine-profiles.md, section 5 and the
// CS-30 row of section 8): `view.support` has WebGPU's shape under WebGL's own
// names, and every step the renderer lacks is held back by a rule that says
// why. Node only: the report is a pure function of the facts.
import { describe, expect, it } from "vitest";
import { CATALOG } from "../packages/core/src/profile/catalog.ts";
import {
  personas,
  webgl2Personas,
  type Webgl2PersonaName,
} from "../packages/core/src/profile/personas.ts";
import { resolve, unmetSupport } from "../packages/core/src/profile/resolve.ts";
import { RULES } from "../packages/core/src/profile/rules.ts";
import {
  REQUIRED_CONTENT,
  support,
} from "../packages/core/src/profile/support.ts";
import { WEBGL2_RULES } from "../packages/core/src/profile/webgl2Rules.ts";
import type { Step, SupportRule } from "../packages/core/src/profile/types.ts";

const NAMES = Object.keys(webgl2Personas) as Webgl2PersonaName[];
const FEATURES = Object.keys(CATALOG);
const CONTEXT = { pixels: 2e6, altitudeKm: 100 };

/** Every WebGPU feature name: none may appear in a WebGL 2 report's own words. */
const WEBGPU_FEATURE_NAMES = [
  "indirect-first-instance",
  "float32-blendable",
  "float32-filterable",
  "timestamp-query",
  "texture-compression-bc",
  "shader-f16",
  "subgroups",
];

describe("the WebGL 2 support report has WebGPU's shape", () => {
  const webgpu = support(personas["m2-chrome"]);

  it.each(NAMES)("%s: the same members, kinds and feature names", (name) => {
    const report = support(webgl2Personas[name]);
    expect(Object.keys(report).sort()).toEqual(Object.keys(webgpu).sort());
    expect(Object.keys(report.content).sort()).toEqual(
      Object.keys(webgpu.content).sort(),
    );
    expect(Object.keys(report.content.optional).sort()).toEqual(
      Object.keys(webgpu.content.optional).sort(),
    );
    expect(Object.keys(report.features).sort()).toEqual(FEATURES.sort());
    expect(report.renderer).toBe("webgl2");
    expect(report.updates).toBe("each-tick");
    expect(Array.isArray(report.paths)).toBe(true);
  });

  it.each(NAMES)(
    "%s: every offered step is the catalog's, in the catalog's order",
    (name) => {
      const report = support(webgl2Personas[name]);
      for (const feature of FEATURES) {
        const catalog = CATALOG[feature as keyof typeof CATALOG]
          .steps as readonly Step[];
        const offered = report.features[feature]!;
        expect(
          catalog.filter((s) => offered.includes(s)),
          feature,
        ).toEqual(offered);
      }
    },
  );

  it.each(NAMES)("%s: lists the required content kinds", (name) => {
    // The renderer as built clears and draws none of globe, terrain, imagery
    // or meshes yet (CS-36 and CS-37 add them); the report states what every
    // renderer owes, so the invariant is checked from its first persona.
    const report = support(webgl2Personas[name]);
    expect(report.content.required).toEqual(REQUIRED_CONTENT);
  });

  it.each(NAMES)(
    "%s: every optional content kind is false, since none is built",
    (name) => {
      const { optional } = support(webgl2Personas[name]).content;
      expect(Object.values(optional).every((v) => v === false)).toBe(true);
      expect(Object.keys(optional).length).toBeGreaterThan(0);
    },
  );

  it.each(NAMES)(
    "%s: names its facts the WebGL way, with none of WebGPU's",
    (name) => {
      const text = support(webgl2Personas[name]).paths.join("\n");
      for (const gpu of WEBGPU_FEATURE_NAMES) {
        expect(text).not.toContain(gpu);
      }
      expect(text).toMatch(/depth: (reversed-z|log)/);
      expect(text).toMatch(/draws: /);
    },
  );

  it("differs between the two personas where the extensions differ", () => {
    const basic = support(webgl2Personas["webgl2-basic"]);
    const chrome = support(webgl2Personas["webgl2-chrome"]);
    // EXT_float_blend is what 32-bit moments need.
    expect(basic.features["translucency"]).toEqual(["moments16"]);
    expect(chrome.features["translucency"]).toEqual(["moments32", "moments16"]);
    expect(basic.paths.join("\n")).toContain("depth: log");
    expect(chrome.paths.join("\n")).toContain("depth: reversed-z");
  });
});

describe("every step WebGL 2 lacks is off, with its reason", () => {
  it.each(NAMES)("%s: each absent step has a rule that fired", (name) => {
    const facts = webgl2Personas[name];
    const report = support(facts);
    let absent = 0;
    for (const feature of FEATURES) {
      const catalog = CATALOG[feature as keyof typeof CATALOG]
        .steps as readonly Step[];
      for (const step of catalog) {
        if (report.features[feature]!.includes(step)) {
          continue;
        }
        absent++;
        const unmet = unmetSupport(feature, step, facts);
        expect(unmet, `${feature} ${String(step)}`).not.toEqual([]);
        for (const rule of unmet) {
          expect(rule.reason.length).toBeGreaterThan(20);
          expect(rule.provenance, rule.id).toBeTruthy();
        }
      }
    }
    // Glare (three steps), city lights and exact translucency, at the least.
    expect(absent).toBeGreaterThanOrEqual(5);
  });

  it.each(NAMES)(
    "%s: a look that asks for an absent feature gets off, with a notice naming the rule and reason",
    (name) => {
      const facts = webgl2Personas[name];
      const effective = resolve({
        facts,
        look: { glare: true, cityLights: true, translucency: "exact" },
        fidelity: "fixed",
        context: CONTEXT,
      });
      expect(effective.features["glare"]!.given).toBe("off");
      expect(effective.features["cityLights"]!.given).toBe("off");
      // A pinned step the renderer lacks gives the best step it has.
      expect(effective.features["translucency"]!.given).toBe(
        support(facts).features["translucency"]![0],
      );
      const kinds = {
        glare: "unsupported",
        cityLights: "unsupported",
        translucency: "unmet",
      };
      for (const [feature, kind] of Object.entries(kinds)) {
        const notice = effective.notices.find((n) => n.feature === feature);
        expect(notice?.kind, feature).toBe(kind);
        expect(notice?.reason, feature).toMatch(/^WebGL 2: /);
        expect(notice?.rule, feature).toMatch(/\.webgl2\./);
      }
    },
  );

  it("a rule holds a step back only on WebGL 2, and every one is data with a source", () => {
    expect(WEBGL2_RULES.length).toBeGreaterThan(0);
    for (const held of WEBGL2_RULES) {
      const rule = held as SupportRule;
      expect(rule.kind).toBe("requires");
      expect(rule.id).toBe(`${rule.feature}.webgl2.${String(rule.step)}`);
      expect(rule.reason).toMatch(/^WebGL 2: /);
      expect(rule.provenance).toMatch(/webgl2-renderer\.md/);
      for (const gpu of WEBGPU_FEATURE_NAMES) {
        expect(rule.reason).not.toContain(gpu);
      }
      expect(RULES).toContain(held);
    }
    // WebGPU keeps every step these rules hold back from WebGL 2.
    const webgpu = support(personas["m2-chrome"]);
    for (const rule of WEBGL2_RULES) {
      const step = (rule as { step: Step }).step;
      expect(webgpu.features[rule.feature], rule.id).toContain(step);
    }
  });
});
