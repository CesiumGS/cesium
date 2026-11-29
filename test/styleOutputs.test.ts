import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_NAMED,
  packNamed,
} from "../packages/core/src/scene/CustomShader.ts";
import {
  STAGE_COMPOSITION_ORDER,
  STYLE_OUTPUTS,
  styleReservedBySlot,
} from "../packages/core/src/scene/styleOutputs.ts";

describe("StyleOutputs (CS-1205)", () => {
  it("reserves these names, types and order", () => {
    expect(STYLE_OUTPUTS.map((o) => `${o.name}:${o.type}`)).toEqual([
      "color:vec4f",
      "opacity:f32",
      "show:bool",
      "size:f32",
      "offset:vec3f",
    ]);
  });

  it("composes the style stage, then a custom shader, then the engine", () => {
    expect([...STAGE_COMPOSITION_ORDER]).toEqual([
      "style",
      "customShader",
      "engine",
    ]);
  });

  it("matches the design note's interface, field for field", () => {
    const note = readFileSync(
      new URL("../docs/design/styling-runtime.md", import.meta.url),
      "utf8",
    );
    const body = /interface StyleOutputs \{([^}]*)\}/.exec(note)?.[1] ?? "";
    const fields = [...body.matchAll(/^\s*(\w+): (\w+);/gm)].map(
      (m) =>
        `${m[1]}:${m[2]!.replace("float4", "vec4f").replace("float3", "vec3f").replace("float", "f32")}`,
    );
    expect(fields).toEqual(STYLE_OUTPUTS.map((o) => `${o.name}:${o.type}`));
  });

  it("takes no named-value room when a draw's style uses no output", () => {
    expect(styleReservedBySlot(MAX_NAMED)).toEqual([0, 0, 0, 0]);
    // Custom shaders keep all 16 floats.
    expect(packNamed(["vec4f", "vec4f", "vec4f", "vec4f"])).toBeDefined();
    expect(
      packNamed(["vec4f", "vec4f", "vec4f", "vec4f", "f32"]),
    ).toBeUndefined();
  });

  it("gives room only to the outputs a draw's style uses, which cross", () => {
    expect(styleReservedBySlot(MAX_NAMED, ["color"])).toEqual([4, 0, 0, 0]);
    // show and offset stay in the vertex stage: no room.
    expect(styleReservedBySlot(MAX_NAMED, ["show", "offset"])).toEqual([
      0, 0, 0, 0,
    ]);
    const used = ["color", "opacity", "size"] as const;
    const reserved = styleReservedBySlot(MAX_NAMED, used);
    expect(reserved.reduce((n, r) => n + r, 0)).toBe(6);
  });

  it("keeps custom shaders' named values out of the used outputs' components", () => {
    const used = ["color", "opacity", "size"] as const;
    const reserved = styleReservedBySlot(MAX_NAMED, used);
    const types = ["vec4f", "vec4f", "vec2f"] as const;
    const places = packNamed(types, used)!;
    expect(places).toBeDefined();
    places.forEach((place, i) => {
      const n = types[i] === "vec4f" ? 4 : 2;
      expect(place.offset).toBeGreaterThanOrEqual(reserved[place.slot]!);
      expect(place.offset + n).toBeLessThanOrEqual(4);
    });
    // 10 floats fit beside them; one more doesn't.
    expect(packNamed(["vec4f", "vec4f", "vec2f", "f32"], used)).toBeUndefined();
  });
});
