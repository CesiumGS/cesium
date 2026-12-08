// CS-57: the shader module, naga at one pinned version in cesium-runtime's
// workspace, built as WebAssembly. It checks what the committed module does,
// that its size record is its real size, and that naga is in this module and
// no other (the runtime's main module links none).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ShaderRefusal } from "../cesium-runtime/wasm/cesium_shader.js";
import { naga } from "./shaderModule.ts";

const wasm = (name: string): Buffer =>
  readFileSync(new URL(`../cesium-runtime/wasm/${name}`, import.meta.url));
const workspace = (name: string): string =>
  readFileSync(new URL(`../cesium-runtime/${name}`, import.meta.url), "utf8");

const VERTEX = `struct U { scale: f32 }
@group(0) @binding(0) var<uniform> u: U;
@vertex fn vs(@location(0) p: vec2<f32>) -> @builtin(position) vec4<f32> {
  return vec4<f32>(p * u.scale, 0.0, 1.0);
}`;

describe("the shader module", () => {
  it("validates WGSL and refuses what naga refuses, with naga's text", () => {
    expect(() =>
      naga.validate("fn f(x: f32) -> f32 { return x; }"),
    ).not.toThrow();
    expect(() => naga.validate("fn bad() -> f32 { return 1u; }")).toThrow(
      ShaderRefusal,
    );
    expect(() => naga.validate("fn (")).toThrow(/expected|error/i);
  });

  it("writes one entry point as GLSL ES 3.00 and names its blocks", () => {
    const g = naga.writeGlsl(VERTEX, { stage: "vertex", entry: "vs" });
    expect(g.code).toMatch(/^#version 300 es\n/);
    expect(g.code).toContain("layout(location = 0) in vec2");
    expect(g.uniformBlocks).toHaveLength(1);
    expect(g.code).toContain(`layout(std140) uniform ${g.uniformBlocks[0]}`);
    expect(() =>
      naga.writeGlsl(VERTEX, { stage: "fragment", entry: "vs" }),
    ).toThrow(ShaderRefusal);
  });

  it("names a texture and its sampler, which GLSL ES combines", () => {
    const g = naga.writeGlsl(
      `@group(0) @binding(1) var t: texture_2d<f32>;
       @group(0) @binding(2) var s: sampler;
       @fragment fn fs(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
         return textureSample(t, s, p.xy);
       }`,
      { stage: "fragment", entry: "fs" },
    );
    expect(g.textures).toEqual([
      { name: expect.any(String), texture: "t", sampler: "s" },
    ]);
  });

  it("lists module-scope names from naga's IR, entry points excluded", () => {
    const names = naga.moduleNames(
      `struct S { a: f32 }
       const k: f32 = 2.0;
       var<private> g: f32;
       fn f(s: S) -> f32 { return s.a * k + g; }
       @compute @workgroup_size(1) fn main() { let x = f(S(1.0)); }`,
    );
    expect([...names].sort()).toEqual(["S", "f", "g", "k"]);
  });

  it("passes text through intact (non-ASCII, large)", () => {
    const comment = `// ${"é→✓ ".repeat(20_000)}\n`;
    expect(() => naga.validate(`${comment}fn f() {}`)).not.toThrow();
  });
});

describe("naga's one version", () => {
  const pinned = /naga = \{ version = "=([\d.]+)"/.exec(
    workspace("crates/shader/Cargo.toml"),
  )?.[1];

  it("is pinned exactly in the shader crate and once in the lockfile", () => {
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    const lock = workspace("Cargo.lock");
    expect(lock.match(/^name = "naga"$/gm)).toHaveLength(1);
    expect(lock).toContain(`name = "naga"\nversion = "${pinned}"`);
  });

  it("is naga's only use in the workspace", () => {
    // Every other crate's manifest: none names naga (the module links it once).
    const crates = readdirSync(
      new URL("../cesium-runtime/crates", import.meta.url),
    ).filter((name) => name !== "shader");
    expect(crates.length).toBeGreaterThan(8);
    for (const crate of crates) {
      expect(workspace(`crates/${crate}/Cargo.toml`), crate).not.toMatch(
        /\bnaga\b/,
      );
    }
  });

  it("is built into the shader module and into no other file", () => {
    expect(wasm("cesium_shader.wasm").includes(`naga-${pinned}/src`)).toBe(
      true,
    );
    for (const name of ["cesium_runtime.wasm"]) {
      expect(wasm(name).includes("naga-"), name).toBe(false);
    }
  });
});

describe("the module's recorded size", () => {
  // Brotli at quality 11 takes seconds over 1 MB and depends on Node's bundled
  // brotli, so `build-shader.mjs --check` holds the brotli figure.
  it("records the committed module's size in bytes", () => {
    const bytes = wasm("cesium_shader.wasm");
    expect(
      JSON.parse(wasm("cesium_shader.size.json").toString()),
    ).toMatchObject({ bytes: bytes.length });
  });
});
