import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { MeshData } from "../packages/core/src/scene/meshes.ts";
import { fakeEngine } from "./fakeGpu.ts";
import { deviceEndsNode, nodeTables } from "./nodeTables.ts";
import { RAY_MODULES, rayBypasses, rayProgram } from "./raySeam.ts";
import { withSourceFileCache } from "./sourceFileCache.ts";
import {
  featureBypasses,
  featureProgram,
  isFeatureModule,
} from "./renderFeatureSeam.ts";

// A hang guard, not a budget (CS-1605). Its hooks that build TypeScript
// programs hit 60 s at a load average near 100 on 2026-11-29. The limit is
// a few times the slowest loaded run, for every test and hook in the file;
// nothing it asserts reads a clock.
const HANG_GUARD_MS = 300_000;
vi.setConfig({ testTimeout: HANG_GUARD_MS, hookTimeout: HANG_GUARD_MS });

/**
 * Seams for later WebGPU features (docs/design/risks.md, "Bindless textures: not in the PoC, designed for in 2.0"'s bindless
 * pattern: design for it, don't build it; plan 5a's call 37). Each is one
 * place every caller goes through, so the feature replaces an emulation
 * there rather than call sites:
 *
 * - per-draw constants (immediates, push constants): records are written
 *   only by `src/render/drawConstants.ts` and read in Slang only through
 *   `drawRecord(index)`;
 * - draw arguments (multi-draw indirect, GPU-driven submission): content
 *   draws are issued only by `src/render/drawArguments.ts`, and a record's
 *   batch's argument slot (`DrawArguments.slotOf`) is its pointer to them;
 * - geometry submission: vertex and index buffers are bound only on the
 *   submission path;
 * - per-draw placements (plan 5a's call 42): the placements buffer is
 *   written only by `src/scene/placementTable.ts` and read in Slang only
 *   through placement.slang's `placementRow`, so a per-draw data backend
 *   (or the later tessellation engine) replaces those two;
 * - rays (a hardware ray-query engine, spec section 7.10): the examples and
 *   `measure` reach rays only through the query interface
 *   (`src/query/queries.ts`, `Engine.queries`), never `castTerrainRay`, a
 *   tileset's ray target, `World.castRays` or a tileset's retained
 *   geometry, so swapping the engine changes the answers, not the callers;
 * - render features (CS-968's answer A, CS-972): a feature's module from
 *   outside the engine reaches the GPU only through its context
 *   (`src/render/features/context.ts`), and the TypeScript checks above
 *   scan it as they scan `src/` (test/renderFeatureSeams.test.ts holds the
 *   context itself).
 *
 * Like test/bindless.test.ts, each check scans the sources, and each
 * detector is first shown to flag a bypass.
 */

const repo = fileURLToPath(new URL("..", import.meta.url));
const root = join(repo, "packages", "core");
const src = join(root, "src");

function files(directory: string, pattern: RegExp): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === "node_modules" || name === "generated"
        ? []
        : files(path, pattern);
    }
    return pattern.test(name) ? [path] : [];
  });
}

/** `source` with comments blanked (newlines kept, so offsets keep lines). */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (c) => " ".repeat(c.length));
}

function lineAt(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
    }
  }
  return line;
}

/** The offset just past the `]` matching the `[` at `open`. */
function closing(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    depth += c === "[" ? 1 : c === "]" ? -1 : 0;
    if (depth === 0) {
      return i + 1;
    }
  }
  return source.length;
}

const ASSIGN = /^\s*(?:\*\*|<<|>>>|>>|[-+*/%&|^])?=(?!=)|^\s*(?:\+\+|--)/;
const ARRAY =
  /(?:\brecords(?:U32|F32)\b|\b(?:records|drawConstants|constants)\.(?:u32|f32)\b)/;

/**
 * Lines of a TypeScript module that write draw records other than through
 * the seam: an element of a record array assigned (also through a local
 * alias of one), a record array filled or set or cast (its read-only type
 * is what keeps other writes out), `writeDrawRecord` called, or the
 * records' mirrored table made.
 */
export function recordWritesOutsideSeam(text: string): number[] {
  const source = stripComments(text);
  const out = new Set<number>();
  // Each write target: a record array anywhere, or a local alias of one
  // from its declaration to the end of its block.
  const targets: { pattern: RegExp; from: number; to: number }[] = [
    { pattern: new RegExp(ARRAY.source, "g"), from: 0, to: source.length },
  ];
  const local = (name: string, from: number) =>
    targets.push({
      pattern: new RegExp(String.raw`(?<![.\w])${name}\b`, "g"),
      from,
      to: blockEnd(source, from),
    });
  const alias = new RegExp(
    String.raw`\b(?:const|let|var)\s+(\w+)\s*=\s*(?:\w+[?!]?\.)*${ARRAY.source}(?!\s*[[.])`,
    "g",
  );
  for (const m of source.matchAll(alias)) {
    local(m[1]!, m.index);
  }
  const destructured =
    /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:\w+[?!]?\.)*(?:records|drawConstants|constants)\b(?!\s*[[.])/g;
  for (const m of source.matchAll(destructured)) {
    for (const part of m[1]!.split(",")) {
      const name = part.split(":").pop()!.trim();
      if (/^\w+$/.test(name)) {
        local(name, m.index);
      }
    }
  }
  // A record array taken by name out of a world's data or a context.
  const named =
    /\b(?:const|let|var)\s*\{([^}]*\brecords(?:U32|F32)\b[^}]*)\}\s*=/g;
  for (const m of source.matchAll(named)) {
    for (const part of m[1]!.split(",")) {
      const [key, name] = part.split(":").map((s) => s.trim());
      if (/^records(?:U32|F32)$/.test(key!)) {
        local(name ?? key!, m.index);
      }
    }
  }
  for (const { pattern, from, to } of targets) {
    for (const m of source.slice(0, to).matchAll(pattern)) {
      if (m.index < from) {
        continue;
      }
      const end = m.index + m[0].length;
      const before = source.slice(Math.max(0, m.index - 2), m.index);
      const after = source.slice(end, end + 200);
      const open = /^\s*\[/.exec(after);
      if (open) {
        const rest = source.slice(closing(source, end + open[0].length - 1));
        if (ASSIGN.test(rest) || before === "++" || before === "--") {
          out.add(lineAt(source, m.index));
        }
      } else if (
        /^\s*\.\s*(?:set|fill|copyWithin)\s*\(/.test(after) ||
        /^\s*as\b/.test(after)
      ) {
        out.add(lineAt(source, m.index));
      }
    }
  }
  for (const m of source.matchAll(/(?<!function\s+)\bwriteDrawRecord\s*\(/g)) {
    out.add(lineAt(source, m.index));
  }
  for (const m of source.matchAll(/new\s+MirroredTable\s*\([^)]*"records"/g)) {
    out.add(lineAt(source, m.index));
  }
  return [...out].sort((a, b) => a - b);
}

/** The offset of the `}` closing the block that holds `offset`. */
function blockEnd(source: string, offset: number): number {
  let depth = 0;
  for (let i = offset; i < source.length; i++) {
    const c = source[i];
    depth += c === "{" ? 1 : c === "}" ? -1 : 0;
    if (depth < 0) {
      return i;
    }
  }
  return source.length;
}

/** The seams' GPU buffers, as the world names them. */
const SEAM_BUFFERS =
  /\b(?:recordBuffer|(?:drawConstants|records)\.buffer|drawArguments\.(?:buffer|itemList))\b/;

/** The placements buffer, as the world and its table name it. */
const PLACEMENT_BUFFERS =
  /\b(?:placementTable\.buffer|placementBuffer|placements)\b/;

/**
 * Lines of a TypeScript module that write a seam's GPU buffer from the CPU
 * (`writeBuffer`, `clearBuffer`, `copyBufferToBuffer` naming it).
 */
export function seamBufferWrites(
  text: string,
  buffers: RegExp = SEAM_BUFFERS,
): number[] {
  const source = stripComments(text);
  const out = new Set<number>();
  for (const m of source.matchAll(
    /\.\s*(?:writeBuffer|clearBuffer|copyBufferToBuffer)\s*\(/g,
  )) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let end = open;
    for (; end < source.length; end++) {
      depth += source[end] === "(" ? 1 : source[end] === ")" ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    if (buffers.test(source.slice(open, end + 1))) {
      out.add(lineAt(source, m.index));
    }
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * The offset ranges of the bodies of the functions named in `names` in a
 * Slang module (definitions only: a forward declaration has no body).
 */
function bodies(source: string, names: readonly string[]): [number, number][] {
  const out: [number, number][] = [];
  const definition = new RegExp(
    String.raw`\b(?:${names.join("|")})\s*\([^()]*\)\s*\{`,
    "g",
  );
  for (const m of source.matchAll(definition)) {
    const open = m.index + m[0].length - 1;
    out.push([open, blockEnd(source, open + 1)]);
  }
  return out;
}

/** Lines of Slang source that index `buffer[` outside the `accessors`. */
function indexedOutside(
  text: string,
  buffer: string,
  accessors: readonly string[],
): number[] {
  const source = stripComments(text);
  const seams = bodies(source, accessors);
  const out = new Set<number>();
  for (const m of source.matchAll(
    new RegExp(String.raw`\b${buffer}\s*\[`, "g"),
  )) {
    if (!seams.some(([from, to]) => m.index > from && m.index < to)) {
      out.add(lineAt(source, m.index));
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Lines of a Slang module that index `records[` outside `drawRecord`. */
export function recordReadsOutsideAccessor(text: string): number[] {
  return indexedOutside(text, "records", ["drawRecord"]);
}

/** Lines of a Slang module that index `placements[` outside `placementRow`. */
export function placementReadsOutsideAccessor(text: string): number[] {
  return indexedOutside(text, "placements", ["placementRow"]);
}

/** Lines of a Slang module that declare a buffer named `placements`. */
export function placementTables(text: string): number[] {
  const source = stripComments(text);
  return [...source.matchAll(/StructuredBuffer\s*<[^>]*>\s+placements\b/g)].map(
    (m) => lineAt(source, m.index),
  );
}

/** cullTables.slang's draw-argument accessors (the arguments' seam). */
const ARGUMENT_ACCESSORS = [
  "argumentSlot",
  "countInstance",
  "countedInstances",
  "storeIndexedArguments",
  "storeArgument",
  "countChunks",
  "countedChunks",
  "storePatchArguments",
  "retestArgumentSlot",
  "addToCounter",
  "counted",
] as const;

/** Lines of a Slang module that index `args[` outside its accessors. */
export function argumentsOutsideAccessors(text: string): number[] {
  return indexedOutside(text, "args", ARGUMENT_ACCESSORS);
}

/** Lines of a Slang module that define any of `names` (with a body). */
export function definitions(text: string, names: readonly string[]): number[] {
  const source = stripComments(text);
  return bodies(source, names).map(([open]) => lineAt(source, open));
}

/** A Slang module's buffers of draw records: line and name. */
export function recordTables(text: string): { line: number; name: string }[] {
  const source = stripComments(text);
  return [
    ...source.matchAll(
      /\b(?:RW)?StructuredBuffer\s*<\s*DrawRecord\s*>\s+(\w+)/g,
    ),
  ].map((m) => ({ line: lineAt(source, m.index), name: m[1]! }));
}

/** Lines of a TypeScript module that issue indexed or indirect draws. */
export function contentDraws(text: string): number[] {
  const source = stripComments(text);
  return [
    ...source.matchAll(
      /\.\s*(?:drawIndexedIndirect|drawIndexed|drawIndirect)\s*\(/g,
    ),
  ].map((m) => lineAt(source, m.index));
}

/**
 * Where a TypeScript module binds vertex or index buffers: `Class.member`
 * per call (members at a class's two-space indentation, as prettier
 * writes them).
 */
export function bufferBinds(text: string): string[] {
  const lines = stripComments(text).split("\n");
  const out: string[] = [];
  let cls = "";
  let member = "";
  for (const line of lines) {
    const c =
      /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/.exec(line);
    if (c) {
      cls = c[1]!;
      member = "";
    } else if (line.startsWith("}")) {
      cls = "";
      member = "";
    }
    const m =
      /^ {2}(?:(?:private|public|protected|static|readonly|async|override|get|set)\s+)*#?(?!(?:if|for|while|switch|return|catch|await|new|throw|typeof|super)\b)(\w+)\s*(?:<[^>]*>)?\s*\(/.exec(
        line,
      );
    if (m) {
      member = m[1]!;
    } else if (/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/.test(line)) {
      cls = "";
      member = /function\s+(\w+)/.exec(line)![1]!;
    }
    const binds = line.match(/\.\s*(?:setVertexBuffer|setIndexBuffer)\s*\(/g);
    for (let k = 0; k < (binds?.length ?? 0); k++) {
      out.push(cls ? `${cls}.${member}` : member);
    }
  }
  return out;
}

/**
 * Modules under `examples/` that keep or read retained geometry for
 * something other than rays, and what for. Rays through it are still
 * flagged by the other rules.
 */
const RETAINED_NOT_FOR_RAYS: Record<string, string> = {
  "examples/design-globe/siteLoader.ts":
    "keeps its tiles' geometry for the measure tool's snaps",
  "examples/clipping/main.ts": "feeds its tiles' triangles to MeshCaps",
  "examples/clipping/picks.ts":
    "wraps each tile in meshGeometry for exact first hits through the clips; castTilesetRays answers visibility only",
};

describe("seam detectors flag bypasses", () => {
  it("record writes", () => {
    const module = `function one() {
const o = i * RECORD_WORDS;
this.recordsU32[o + FLAGS_WORD] = 1;
const x = this.recordsU32[o + FLAGS_WORD]!;
this.recordsF32[o + RADIUS_WORD] -= 2;
const u = this.recordsU32;
u[o] |= 4;
if (u[o] === 4) {}
this.drawConstants.u32[o] = 1;
const { u32 } = this.drawConstants;
u32[a[o]] = 3;
// this.recordsU32[o] = 1;
writeDrawRecord(f32, u32, 0, data);
this.records.f32.fill(0);
new MirroredTable(ctx, "records", RECORD_WORDS, n);
new MirroredTable(ctx, "transforms", TRANSFORM_WORDS, n);
}
function other() {
  const u = this.transforms.u32;
  u[o] = 1;
  const flags = this.recordsU32[o + FLAGS_WORD]!;
  this.flags[o] = flags;
  const w = this.recordsU32 as Uint32Array;
  (this.drawConstants.f32 as unknown as Float32Array)[o] = 2;
}`;
    expect(recordWritesOutsideSeam(module)).toEqual([
      3, 5, 7, 9, 11, 13, 14, 15, 23, 24,
    ]);
  });

  it("record writes in a helper that takes the world as an argument", () => {
    const module = `function moved(world: World, engine: Engine) {
  const u = world.recordsU32;
  u[o] |= 4;
  world.recordsF32[o + RADIUS_WORD] -= 2;
  const { u32 } = world.drawConstants;
  u32[o] = 3;
  const c = engine.world!.recordsU32;
  c[o] = 1;
  const flags = world.recordsU32[o]!;
  this.flags[o] = flags;
}`;
    expect(recordWritesOutsideSeam(module)).toEqual([3, 4, 6, 8]);
  });

  it("record writes through a world's rasterizer data", () => {
    const module = `function moved(world: DrawWorld) {
  const u = world.draws.recordsU32;
  u[o] |= 4;
  world.draws.recordsF32[o] -= 2;
  const { recordsU32 } = world.raster;
  recordsU32[o] = 1;
  const { recordsF32: f } = world.raster;
  f[o] = 1;
  const { u32 } = world.draws.drawConstants;
  u32[o] = 3;
}`;
    expect(recordWritesOutsideSeam(module)).toEqual([3, 4, 6, 8, 10]);
  });

  it("CPU writes of the seams' GPU buffers", () => {
    const module = `queue.writeBuffer(this.recordBuffer, 0, data);
queue.writeBuffer(this.batchBuffer, 0, table);
encoder.clearBuffer(
  this.drawArguments.buffer,
  0,
  20,
);
encoder.copyBufferToBuffer(old, 0, this.drawConstants.buffer, 0, n);
queue.writeBuffer(this.drawArguments.itemList, 0, f(a, b));
pass.setBindGroup(0, group(this.recordBuffer));
queue.writeBuffer(world.raster.records.buffer, 0, data);`;
    expect(seamBufferWrites(module)).toEqual([1, 3, 8, 9, 11]);
  });

  it("record reads in Slang", () => {
    const module = `[[vk::binding(0, 1)]] StructuredBuffer<DrawRecord> records;
DrawRecord drawRecord(uint index);
uint early(uint i) {
  return records[i].flags;
}
[ForceInline]
public DrawRecord drawRecord(uint index) {
  return records[index];
}
void main() {
  DrawRecord r = drawRecord(i);
  uint f = records[i].flags;
  // records[i]
}`;
    // A forward declaration is not the seam.
    expect(recordReadsOutsideAccessor(module)).toEqual([4, 12]);
    expect(definitions(module, ["drawRecord"])).toEqual([7]);
  });

  it("record tables in Slang under another name, or read-write", () => {
    const module = `[[vk::binding(0, 1)]] StructuredBuffer<DrawRecord> records;
[[vk::binding(1, 1)]] StructuredBuffer< DrawRecord > draws;
[[vk::binding(2, 1)]] RWStructuredBuffer<DrawRecord> scratch;
uint f(uint i) {
  return draws[i].flags; // no records[: only the name gives it away
}`;
    expect(recordReadsOutsideAccessor(module)).toEqual([]);
    expect(recordTables(module)).toEqual([
      { line: 1, name: "records" },
      { line: 2, name: "draws" },
      { line: 3, name: "scratch" },
    ]);
  });

  it("draw arguments in Slang", () => {
    const module = `[[vk::binding(7, 1)]] public RWStructuredBuffer<Atomic<uint>> args;
public uint argumentSlot(uint batch) {
  uint a = batch * ARGUMENT_WORDS;
  return a;
}
public void storeArgument(uint a, uint word, uint value) {
  args[a + word].store(value);
}
void append(uint batch, uint item) {
  uint slot = args[batch * 5u + 1u].add(1u);
}
void writePointArgs() {
  uint a = argumentSlot(pointCull.batch);
  storeArgument(a, 0u, 6u);
  args[a + 1u].store(1u);
}`;
    expect(argumentsOutsideAccessors(module)).toEqual([10, 15]);
    expect(definitions(module, ARGUMENT_ACCESSORS)).toEqual([2, 6]);
  });

  it("placements in Slang, and CPU writes of their buffer", () => {
    const module = `[[vk::binding(7, 1)]] StructuredBuffer<float4> placements;
[ForceInline]
float4 placementRow(uint row) {
  return placements[row];
}
float3 sneak(uint at) {
  return placements[at + 1u].xyz;
}`;
    expect(placementReadsOutsideAccessor(module)).toEqual([7]);
    expect(placementTables(module)).toEqual([1]);
    expect(
      placementTables("RWStructuredBuffer< float4 > placements;\n"),
    ).toEqual([1]);
    const writes = `queue.writeBuffer(this.placementTable.buffer, 0, data);
queue.writeBuffer(this.recordBuffer, 0, data);
encoder.copyBufferToBuffer(
  old, 0, placements, 0, n,
);
pass.setBindGroup(1, group(this.placementTable.buffer));`;
    expect(seamBufferWrites(writes, PLACEMENT_BUFFERS)).toEqual([1, 3]);
  });

  it("content draws and buffer binds", () => {
    const module = `export class World {
  private recordBundle(): void {
    encoder.setIndexBuffer(b, "uint32");
  }
  encodeTranslucent(pass: GPURenderPassEncoder): void {
    pass.setVertexBuffer(0, list);
    pass.draw(3);
    pass.drawIndexed(6, 1);
    pass.drawIndexedIndirect(args, 0);
  }
}
function overlay() {
  pass.drawIndirect(args, 0);
}`;
    expect(contentDraws(module)).toEqual([8, 9, 13]);
    expect(bufferBinds(module)).toEqual([
      "World.recordBundle",
      "World.encodeTranslucent",
    ]);
  });
});

describe("the ray seam's detector flags bypasses", () => {
  it("by what imports and names resolve to, and members of any spelling", () => {
    // Each line marked "rays" or "retained" must be flagged so, and no
    // other line: aliases, namespaces, a re-exporting module, dynamic and
    // type imports, members bracketed or destructured, a tile under
    // another name.
    const lines = [
      `import { castTerrainRay } from "../packages/core/src/globe/terrainRay.ts"; // rays`,
      `import { castTerrainRay as trace } from "./__ray_seam_barrel__.ts"; // rays`,
      `import * as next from "./__ray_seam_barrel__.ts";`,
      `import type { TerrainRayTarget } from "../packages/core/src/globe/terrainRay.ts"; // rays`,
      `import { drawBackend } from "../packages/core/src/query/drawBackend.ts"; // rays`,
      `import { castEllipsoid } from "../packages/core/src/query/ellipsoidBackend.ts"; // rays`,
      `import { castFrameRays } from "../packages/core/src/query/frameRays.ts"; // rays`,
      `import { terrainQueries, terrainBackend } from "../packages/core/src/query/terrainBackend.ts"; // rays`,
      `import { terrainQueries as fine } from "../packages/core/src/query/terrainBackend.ts";`,
      `import type { Tile } from "../packages/core/src/streaming/Tile.ts";`,
      `import type { World } from "../packages/core/src/scene/World.ts";`,
      `import type { Engine } from "../packages/core/src/scene/Engine.ts";`,
      `export * from "../packages/core/src/query/drawBackend.ts"; // rays`,
      `export { castRays as moved } from "../packages/core/src/scene/world/rays.ts"; // rays`,
      `export { globeTarget } from "../packages/core/src/query/terrainBackend.ts"; // rays`,
      `declare const tile: Tile;`,
      `declare const world: World;`,
      `declare const engine: Engine;`,
      `declare const target: TerrainRayTarget;`,
      `// castTerrainRay and world.castRays in a comment are no call.`,
      `void next.castTerrainRay; // rays`,
      `void trace; // rays`,
      `const w = world;`,
      `void w.castRays([], {}); // rays`,
      `void engine.queries.castRays({ anchor: undefined, seconds: 0, rays: [], targets: [] });`,
      `const q = engine.queries;`,
      `void q.castRays({ anchor: undefined, seconds: 0, rays: [], targets: [] });`,
      `void world["castRays"]; // rays`,
      `const { castRays } = world; // rays`,
      `void castRays;`,
      `void engine.tilesets[0]!.terrainRayTarget(1); // rays`,
      `const t = tile;`,
      `void t.geometry; // retained`,
      `const { geometry } = tile; // retained`,
      `void geometry;`,
      `void tile["geometry"]; // retained`,
      `const overlay = { geometry: 1 };`,
      `void overlay.geometry;`,
      `const options = { retainGeometry: true }; // retained`,
      `void options;`,
      `void (await import("../packages/core/src/globe/terrainRay.ts")); // rays`,
      `void fine; void target;`,
      `void terrainQueries; void terrainBackend; // rays`,
      `void castEllipsoid; void castFrameRays; // rays`,
      `export {};`,
    ];
    const marked = (mark: string) =>
      lines.flatMap((l, i) => (l.endsWith(`// ${mark}`) ? [i + 1] : []));
    const path = join(repo, "examples", "__ray_seam_snippet__.ts");
    // A barrel that passes castTerrainRay on, as core's index did until
    // CS-977 took it off the public entry.
    const barrel = join(repo, "examples", "__ray_seam_barrel__.ts");
    const program = rayProgram([], {
      [path]: lines.join("\n"),
      [barrel]: `export { castTerrainRay } from "../packages/core/src/globe/terrainRay.ts";`,
    });
    expect(rayBypasses(program, program.getSourceFile(path)!)).toEqual({
      rays: marked("rays"),
      retained: marked("retained"),
    });
  });
});

describe("the per-draw constants seam", () => {
  it("writes draw records only in src/render/drawConstants.ts", () => {
    const seam = join(src, "render", "drawConstants.ts");
    const violations: string[] = [];
    for (const path of files(src, /\.ts$/)) {
      if (path === seam) {
        continue;
      }
      for (const line of recordWritesOutsideSeam(readFileSync(path, "utf8"))) {
        violations.push(`${relative(root, path)}:${line}`);
      }
    }
    expect(violations).toEqual([]);
    // The seam is where they are written.
    expect(
      recordWritesOutsideSeam(readFileSync(seam, "utf8")).length,
    ).toBeGreaterThan(0);
  });

  it("reads draw records in Slang only through drawRecord", () => {
    // The modules that bind the records, each with its accessor: a
    // per-draw constants backend replaces these four functions.
    const readers = [
      "cullTables.slang",
      "surface.slang",
      "raycast.slang",
      "layouts.slang",
    ].map((name) => join(src, "shaders", name));
    const violations: string[] = [];
    for (const path of files(src, /\.slang$/)) {
      const text = readFileSync(path, "utf8");
      const where = relative(root, path);
      for (const line of recordReadsOutsideAccessor(text)) {
        violations.push(`${where}:${line} reads records[`);
      }
      const reader = readers.includes(path);
      for (const line of definitions(text, ["drawRecord"])) {
        if (!reader) {
          violations.push(`${where}:${line} defines drawRecord`);
        }
      }
      for (const { line, name } of recordTables(text)) {
        if (!reader || name !== "records") {
          violations.push(`${where}:${line} binds draw records as ${name}`);
        }
      }
    }
    expect(violations).toEqual([]);
    for (const path of readers) {
      const text = readFileSync(path, "utf8");
      expect(
        /\bDrawRecord\s+drawRecord\s*\(\s*uint\s+\w+\s*\)/.test(text),
      ).toBe(true);
      expect(definitions(text, ["drawRecord"]).length).toBe(1);
      expect(recordTables(text).map((t) => t.name)).toEqual(["records"]);
    }
  });

  it("writes the records' GPU table only through the seam", () => {
    const seams = [
      join(src, "render", "drawConstants.ts"),
      join(src, "render", "drawArguments.ts"),
    ];
    const violations: string[] = [];
    for (const path of files(src, /\.ts$/)) {
      if (seams.includes(path)) {
        continue;
      }
      for (const line of seamBufferWrites(readFileSync(path, "utf8"))) {
        violations.push(`${relative(root, path)}:${line}`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe("the placements buffer", () => {
  const module = join(src, "shaders", "placement.slang");
  const table = join(src, "scene", "placementTable.ts");

  it("is read in Slang only through placement.slang's placementRow", () => {
    const violations: string[] = [];
    for (const path of files(src, /\.slang$/)) {
      const text = readFileSync(path, "utf8");
      const where = relative(root, path);
      for (const line of placementReadsOutsideAccessor(text)) {
        violations.push(`${where}:${line} reads placements[`);
      }
      if (path !== module) {
        for (const line of placementTables(text)) {
          violations.push(`${where}:${line} binds placements`);
        }
        for (const line of definitions(text, ["placementRow"])) {
          violations.push(`${where}:${line} defines placementRow`);
        }
      }
    }
    expect(violations).toEqual([]);
    const text = readFileSync(module, "utf8");
    expect(placementTables(text).length).toBe(1);
    expect(definitions(text, ["placementRow"]).length).toBe(1);
  });

  it("is written only by src/scene/placementTable.ts", () => {
    const violations: string[] = [];
    for (const path of files(src, /\.ts$/)) {
      if (path === table) {
        continue;
      }
      for (const line of seamBufferWrites(
        readFileSync(path, "utf8"),
        PLACEMENT_BUFFERS,
      )) {
        violations.push(`${relative(root, path)}:${line}`);
      }
    }
    expect(violations).toEqual([]);
    // Its own writes go through `this.gpu`; the buffer is made only there.
    for (const path of files(src, /\.ts$/)) {
      if (path !== table) {
        expect(readFileSync(path, "utf8")).not.toMatch(/"world\.placements"/);
      }
    }
    expect(readFileSync(table, "utf8")).toMatch(/"world\.placements"/);
  });
});

describe("the draw-arguments and geometry-submission seams", () => {
  const seam = join(src, "render", "drawArguments.ts");
  const stars = join(src, "atmosphere", "Sky.ts");
  const STAR_DRAW = "pass.drawIndirect(view.starArgs,";

  it("issues indexed and indirect draws only in src/render/drawArguments.ts", () => {
    const violations: string[] = [];
    for (const path of files(src, /\.ts$/)) {
      if (path === seam) {
        continue;
      }
      const text = readFileSync(path, "utf8");
      const lines = stripComments(text).split("\n");
      for (const line of contentDraws(text)) {
        // The stars' strips aren't content: no index buffer and no draw record, and
        // their own compute pass writes the arguments (Sky.starCull).
        if (path === stars && lines[line - 1]!.includes(STAR_DRAW)) {
          continue;
        }
        violations.push(`${relative(root, path)}:${line}`);
      }
    }
    expect(violations).toEqual([]);
    expect(contentDraws(readFileSync(seam, "utf8")).length).toBeGreaterThan(0);
    // The exception holds for that one call, and only there.
    expect(readFileSync(stars, "utf8")).toContain(STAR_DRAW);
    expect(
      contentDraws(
        `pass.drawIndirect(view.starArgs, 0);\npass.drawIndirect(args, 0);`,
      ),
    ).toHaveLength(2);
  });

  it("reaches draw arguments in Slang only through cullTables' accessors", () => {
    const tables = join(src, "shaders", "cullTables.slang");
    const violations: string[] = [];
    for (const path of files(src, /\.slang$/)) {
      const text = readFileSync(path, "utf8");
      for (const line of argumentsOutsideAccessors(text)) {
        violations.push(`${relative(root, path)}:${line} indexes args[`);
      }
      if (path !== tables) {
        for (const line of definitions(text, ARGUMENT_ACCESSORS)) {
          violations.push(
            `${relative(root, path)}:${line} defines an accessor`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
    expect(
      definitions(readFileSync(tables, "utf8"), ARGUMENT_ACCESSORS).length,
    ).toBe(ARGUMENT_ACCESSORS.length);
  });

  it("binds vertex and index buffers only on the submission path", () => {
    // Slabs (index buffers) and the overlays; the batches' item lists are
    // bound by DrawArguments.drawBatch.
    const allowed = new Set([
      "src/render/world/tables.ts: bindSlab",
      "src/render/view/outputPasses.ts: drawOverlays",
    ]);
    const violations: string[] = [];
    for (const path of files(src, /\.ts$/)) {
      if (path === seam) {
        continue;
      }
      const file = relative(root, path).replaceAll("\\", "/");
      for (const where of bufferBinds(readFileSync(path, "utf8"))) {
        // A free function's name alone says nothing: its file counts too.
        if (!allowed.has(where) && !allowed.has(`${file}: ${where}`)) {
          violations.push(`${file}: ${where}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

const square: MeshData = {
  positions: new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
};

describe("DrawArguments.slotOf", () => {
  let engine: Engine;
  /** The offsets of the opaque bundle's indirect draws. */
  let offsets: number[] = [];

  beforeAll(async () => {
    engine = await fakeEngine();
    const device = engine.gpu.device as unknown as Record<string, unknown>;
    const create = device.createRenderBundleEncoder as (
      d: GPURenderBundleEncoderDescriptor,
    ) => GPURenderBundleEncoder;
    device.createRenderBundleEncoder = (
      d: GPURenderBundleEncoderDescriptor,
    ) => {
      const encoder = create(d) as unknown as Record<string, unknown>;
      if (d.label === "world.bundle") {
        encoder.drawIndexedIndirect = (_: GPUBuffer, offset: number) => {
          offsets.push(offset);
        };
      }
      return encoder as unknown as GPURenderBundleEncoder;
    };
  });

  it("is the byte offset of the record's batch's arguments", () => {
    const world = engine.createWorld({
      maxDraws: 64,
      vertexBytes: 1 << 18,
      indexBytes: 1 << 18,
    });
    // Three meshes, three batches; a fourth draw shares the first's.
    const meshes = [0, 1, 2].map(() => world.addMesh(square));
    const draws = meshes.map((mesh, i) =>
      world.addDraw({ mesh, origin: new Float64Array([i, 0, 0]) }),
    );
    const shared = world.addDraw({
      mesh: meshes[0]!,
      origin: new Float64Array([0, 1, 0]),
    });
    const args = world.raster.drawArguments;
    const slots = draws.map((d) => args.slotOf(d.index));
    // Five 32-bit words (20 bytes) a batch.
    expect([...slots].sort((a, b) => a - b)).toEqual([0, 20, 40]);
    expect(args.slotOf(shared.index)).toBe(slots[0]);
    // The bundle draws each batch from that slot.
    offsets = [];
    world.prepareFrame();
    expect([...offsets].sort((a, b) => a - b)).toEqual([0, 20, 40]);
    // A slot that holds no draw has no arguments: removed, never used, or
    // past the table.
    world.removeDraw(shared);
    expect(() => args.slotOf(shared.index)).toThrow(RangeError);
    expect(args.slotOf(draws[0]!.index)).toBe(slots[0]);
    expect(() => args.slotOf(shared.index + 1)).toThrow(RangeError);
    expect(() => args.slotOf(1 << 20)).toThrow(RangeError);
    expect(() => args.slotOf(-1)).toThrow(RangeError);
    expect(() => args.slotOf(0.5)).toThrow(RangeError);
    world.destroy();
  });
});

describe("the ray seam", () => {
  const examples = join(repo, "examples");
  const measure = join(repo, "packages", "measure", "src");
  let program: ReturnType<typeof rayProgram>;
  let scanned: string[];
  beforeAll(() => {
    scanned = [...files(examples, /\.ts$/), ...files(measure, /\.ts$/)];
    program = rayProgram(scanned);
  });

  it("examples and measure reach rays only through the query interface", () => {
    const violations: string[] = [];
    const allowed = new Set<string>();
    for (const path of scanned) {
      const where = relative(repo, path).replaceAll("\\", "/");
      const found = rayBypasses(program, program.getSourceFile(path)!);
      for (const line of found.rays) {
        violations.push(`${where}:${line} reaches rays around src/query`);
      }
      if (found.retained.length > 0 && where in RETAINED_NOT_FOR_RAYS) {
        allowed.add(where);
      } else {
        for (const line of found.retained) {
          violations.push(
            `${where}:${line} reads a tileset's retained geometry (rays go through src/query; another use goes in RETAINED_NOT_FOR_RAYS with its reason)`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
    // Each allowance still holds: a stale one would let rays in unseen.
    expect([...allowed].sort()).toEqual(
      Object.keys(RETAINED_NOT_FOR_RAYS).sort(),
    );
  }, 300_000);

  it("the query interface's backends are where rays are reached", () => {
    const scan = (path: string) =>
      rayBypasses(program, program.getSourceFile(path)!).rays;
    // castTerrainRay imported and called, the globe's ray target read.
    expect(scan(RAY_MODULES.terrainBackend).length).toBeGreaterThanOrEqual(3);
    // The world's GPU cast called.
    expect(scan(RAY_MODULES.drawBackend).length).toBeGreaterThanOrEqual(1);
  });
});

/**
 * The names the core's entry exports from the render features' modules
 * (`src/render/features/`): a render feature is the renderer half of a
 * module, so a source's content half reaches none of them (CS-848).
 */
function renderFeatureExports(): string[] {
  const path = join(src, "index.ts");
  const index = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const names: string[] = [];
  for (const statement of index.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text.startsWith("./render/features/") &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      names.push(...statement.exportClause.elements.map((e) => e.name.text));
    }
  }
  return names;
}

/**
 * The content-source seam (CS-847, docs/design/content-source-seam.md): a
 * source sees only its `SourceHost` and writes only through sinks, so no
 * file under a source module imports `World`, `Engine`, the renderer
 * (`src/render/`) or the GPU layer (`src/gpu/`), even for a type: by a
 * relative path into the core, or by name from a barrel (`@cesium/core`,
 * the umbrella, or a relative `index.ts`). A barrel's names can't be
 * checked through a namespace import, `export *` or a dynamic `import()`,
 * so those are refused from a source module. The source modules are the
 * seam's own directory, the engine's own kinds (`src/gltf/`, CS-556), and
 * every source and loader package (CS-845's `source-*` and `loader-*`), as
 * they come. The line of each bypass is
 * named; add to the seam, don't go around it.
 */
const SOURCE_REFUSED_NAMES = new Set([
  "World",
  "Engine",
  "RenderContext",
  ...renderFeatureExports(),
]);
const CORE_PACKAGES = /^(?:@cesium\/core|@cesium\/next|cesium)(?:\/|$)/;

/** How a module is reached: by names, or whole (namespace, `export *`, `import()`). */
type Reach = { readonly names: readonly string[] } | "whole";

export function sourceSeamBypasses(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const at = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  /** A barrel's names, or the barrel whole. */
  const checkBarrel = (node: ts.Node, specifier: string, reach: Reach) => {
    if (reach === "whole") {
      out.push(`${at(node)}: * from ${specifier}`);
      return;
    }
    const refused = reach.names.filter((n) => SOURCE_REFUSED_NAMES.has(n));
    if (refused.length > 0) {
      out.push(`${at(node)}: ${refused.join(", ")} from ${specifier}`);
    }
  };
  const check = (node: ts.Node, specifier: string, reach: Reach) => {
    if (specifier.startsWith(".")) {
      const to = resolve(dirname(file), specifier.replace(/\?.*$/, ""));
      const inCore = relative(src, to).replaceAll("\\", "/");
      if (inCore.startsWith("..")) {
        return;
      }
      if (
        inCore === "scene/World.ts" ||
        inCore === "scene/Engine.ts" ||
        inCore === "scene/RenderContext.ts" ||
        inCore.startsWith("render/") ||
        inCore.startsWith("gpu/")
      ) {
        out.push(`${at(node)}: ${specifier}`);
      } else if (
        inCore === "" ||
        /(?:^|\/)index(?:\.[jt]s)?$/.test(inCore) ||
        !/\.[jt]s$/.test(inCore)
      ) {
        // A barrel: the core's own index, or a directory's.
        checkBarrel(node, specifier, reach);
      }
    } else if (CORE_PACKAGES.test(specifier)) {
      if (/\/(?:render|gpu)(?:\/|$)/.test(specifier)) {
        out.push(`${at(node)}: ${specifier}`);
      } else {
        checkBarrel(node, specifier, reach);
      }
    }
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      check(
        node,
        node.moduleSpecifier.text,
        // A side-effect import reaches no names; a default one, a
        // namespace one or both reach the module whole.
        clause === undefined
          ? { names: [] }
          : clause.name !== undefined ||
              (bindings !== undefined && ts.isNamespaceImport(bindings))
            ? "whole"
            : {
                names:
                  bindings?.elements.map(
                    (e) => (e.propertyName ?? e.name).text,
                  ) ?? [],
              },
      );
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.exportClause;
      check(
        node,
        node.moduleSpecifier.text,
        clause && ts.isNamedExports(clause)
          ? {
              names: clause.elements.map(
                (e) => (e.propertyName ?? e.name).text,
              ),
            }
          : "whole",
      );
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      check(node, node.arguments[0].text, "whole");
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      let q = node.qualifier;
      while (q && ts.isQualifiedName(q)) {
        q = q.left;
      }
      check(
        node,
        node.argument.literal.text,
        q ? { names: [q.text] } : "whole",
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Every TypeScript file of the source modules, absolute. */
function sourceModuleFiles(): string[] {
  const packagesDir = join(repo, "packages");
  const adapters = readdirSync(packagesDir).filter((name) =>
    /^(?:source|loader)-/.test(name),
  );
  return [
    ...files(join(src, "source"), /\.ts$/),
    // The engine's own kinds, held to the same rule (CS-556).
    ...files(join(src, "gltf"), /\.ts$/),
    ...adapters.flatMap((name) => {
      const dir = join(packagesDir, name, "src");
      return statSync(dir, { throwIfNoEntry: false })?.isDirectory()
        ? files(dir, /\.ts$/)
        : [];
    }),
  ];
}

describe("the content-source seam", () => {
  it("no file under a source module imports World, Engine, src/render/ or src/gpu/", () => {
    const scanned = sourceModuleFiles();
    expect(scanned.length).toBeGreaterThanOrEqual(6);
    const found = scanned.flatMap((path) =>
      sourceSeamBypasses(path, readFileSync(path, "utf8")).map(
        (hit) => `${relative(repo, path).replaceAll("\\", "/")}:${hit}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it("its detector flags each bypass by line: paths, types, dynamic imports, names from the package and imports through a barrel", () => {
    const file = join(src, "source", "sample.ts");
    const plant = [
      'import type { StableId } from "../scene/identity.ts";',
      'import type { World } from "../scene/World.ts";',
      'import { Engine } from "../scene/Engine.ts";',
      'export { packRecord } from "../render/drawConstants.ts";',
      'type D = import("../gpu/GpuDevice.ts").GpuDevice;',
      'const r = () => import("../render/view/viewFrame.ts");',
      'import type { World as W, StableId as S } from "@cesium/core";',
      'import { type Engine as E } from "cesium";',
      'import type { DrawSink } from "../streaming/DrawSink.ts";',
      'import { FetchProvider } from "@cesium/core";',
    ].join("\n");
    expect(sourceSeamBypasses(file, plant)).toEqual([
      "2: ../scene/World.ts",
      "3: ../scene/Engine.ts",
      "4: ../render/drawConstants.ts",
      "5: ../gpu/GpuDevice.ts",
      "6: ../render/view/viewFrame.ts",
      "7: World from @cesium/core",
      "8: Engine from cesium",
    ]);
    // Through a barrel: a relative index's names, and any barrel whole.
    const barrels = [
      'import type { World } from "../index.ts";',
      'import type { StableId, DrawSink } from "../index.ts";',
      'import * as core from "@cesium/core";',
      'const c = await import("@cesium/core");',
      'export * from "../index.ts";',
      'import core2 from "@cesium/core";',
      'type All = typeof import("@cesium/core");',
      'import type { Engine as E2 } from "..";',
      'import * as identity from "../scene/identity.ts";',
    ].join("\n");
    expect(sourceSeamBypasses(file, barrels)).toEqual([
      "1: World from ../index.ts",
      "3: * from @cesium/core",
      "4: * from @cesium/core",
      "5: * from ../index.ts",
      "6: * from @cesium/core",
      "7: * from @cesium/core",
      "8: Engine from ..",
    ]);
    // A source package's own file, by the same rules.
    const adapter = join(repo, "packages", "source-sample", "src", "kind.ts");
    expect(
      sourceSeamBypasses(adapter, 'import type { World } from "@cesium/core";'),
    ).toEqual(["1: World from @cesium/core"]);
  });
});

/**
 * A program over the source modules, for the checks that need types; with
 * `virtual`, one more file held in memory (a detector's planted bypass).
 */
function sourceProgram(
  paths: readonly string[],
  virtual?: { readonly path: string; readonly text: string },
): ts.Program {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    lib: ["lib.es2023.d.ts", "lib.dom.d.ts"],
  };
  const host = withSourceFileCache(ts.createCompilerHost(options));
  if (virtual) {
    const getSourceFile = host.getSourceFile.bind(host);
    const fileExists = host.fileExists.bind(host);
    host.getSourceFile = (name, language, ...rest) =>
      name === virtual.path
        ? ts.createSourceFile(name, virtual.text, language, true)
        : getSourceFile(name, language, ...rest);
    host.fileExists = (name) => name === virtual.path || fileExists(name);
  }
  return ts.createProgram(
    [...paths, ...(virtual ? [virtual.path] : [])],
    options,
    host,
  );
}

/**
 * Rule 3 of the content-source seam (CS-1101 A): the engine's own text (an
 * error it throws, a report, a budget message) names a content by the
 * label it mints (`labelOf`: its kind and an ordinal), never by its name, a
 * content key or a row key. A message may hold a label (`label`, `x.label`),
 * `where` or `message` (itself a message, checked where it is built), a source's own
 * error text (`messageOf`), a number, a boolean, a union of the engine's
 * literal words, and what this table lists, each with its reason; the line
 * of anything else is named. A message is an `…Error`'s argument, a
 * `report…` call's first, or a `where` or `message` variable's value.
 */
const SOURCE_MESSAGE_ALLOWED: Readonly<Record<string, string>> = {
  "budget.ts: name": "an option's name, a literal at each call",
  "editing.ts: name":
    "a change set's meta field's name: names the field it refuses, never a value",
  "editing.ts: JSON.stringify(name.slice(0, 64))":
    "a change set's field name, cut to 64 characters: names the field it refuses, never a value",
  "registry.ts: String(module).slice(0, 80)":
    "a kind's module reference, the host's code, cut to 80 characters",
  "registry.ts: ref.id": "a kind's ID, which the host registers",
  "registry.ts: id": "a kind's ID, which the host registers",
  "registry.ts: kind.id": "a kind's ID, which the host registers",
  "registry.ts: asset.kind": "a kind's ID, as a resolver names it",
  "runtime.ts: resolver.id": "a resolver's ID, which the host adds",
  "runtime.ts: spec.type": "a decoder's job type, its kind's code",
  "sinks.ts: sink":
    "a sink's name: features, points, or a render feature's ID, its kind's",
  "sinks.ts: name": "a column's name, the source's schema: never a key",
};

export function sourceMessageLeaks(
  program: ts.Program,
  file: string,
): string[] {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file)!;
  const name = relative(join(src, "source"), file).replaceAll("\\", "/");
  const out: string[] = [];
  const seen = new Set<ts.Node>();
  const words = (type: ts.Type): boolean =>
    (type.flags &
      (ts.TypeFlags.NumberLike |
        ts.TypeFlags.BigIntLike |
        ts.TypeFlags.BooleanLike |
        ts.TypeFlags.StringLiteral |
        ts.TypeFlags.Undefined |
        ts.TypeFlags.Null)) !==
      0 ||
    (type.isUnion() && type.types.every(words));
  const check = (e: ts.Expression) => {
    if (seen.has(e)) {
      return;
    }
    seen.add(e);
    const text = e.getText(source);
    if (
      /(?:^|\.)label$/.test(text) ||
      text === "where" ||
      text === "message" ||
      /^messageOf\(/.test(text) ||
      words(checker.getTypeAtLocation(e)) ||
      Object.hasOwn(SOURCE_MESSAGE_ALLOWED, `${name}: ${text}`)
    ) {
      return;
    }
    const line = source.getLineAndCharacterOfPosition(e.getStart(source)).line;
    out.push(`${line + 1}: ${text}`);
  };
  const isPlus = (n: ts.Node): n is ts.BinaryExpression =>
    ts.isBinaryExpression(n) &&
    n.operatorToken.kind === ts.SyntaxKind.PlusToken;
  /** A message: its text's every interpolated or concatenated part. */
  const message = (n: ts.Expression): void => {
    if (ts.isParenthesizedExpression(n)) {
      message(n.expression);
    } else if (ts.isTemplateExpression(n)) {
      n.templateSpans.forEach((span) => check(span.expression));
    } else if (isPlus(n)) {
      message(n.left);
      message(n.right);
    } else if (ts.isConditionalExpression(n)) {
      message(n.whenTrue);
      message(n.whenFalse);
    } else if (!ts.isStringLiteralLike(n)) {
      check(n);
    }
  };
  const visit = (n: ts.Node) => {
    if (
      ts.isNewExpression(n) &&
      ts.isIdentifier(n.expression) &&
      /Error$/.test(n.expression.text) &&
      n.arguments?.[0]
    ) {
      message(n.arguments[0]);
    } else if (ts.isCallExpression(n) && n.arguments[0]) {
      const callee = n.expression;
      const called = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : "";
      if (/^report/.test(called)) {
        message(n.arguments[0]);
      }
    } else if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      /^(?:where|message)$/.test(n.name.text) &&
      n.initializer
    ) {
      message(n.initializer);
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  return out;
}

describe("the content-source seam's own text names content by its label (CS-1101 A)", () => {
  it("no message under src/source/ interpolates a name, a content key or a row key", () => {
    const paths = files(join(src, "source"), /\.ts$/);
    expect(paths.length).toBeGreaterThanOrEqual(8);
    const program = sourceProgram(paths);
    const found = paths.flatMap((path) =>
      sourceMessageLeaks(program, path).map(
        (hit) => `${relative(repo, path).replaceAll("\\", "/")}:${hit}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it("its detector flags each leak by line: a key, a name, a URL, in a template, a concatenation or a variable", () => {
    const path = join(src, "source", "planted.ts");
    const text = [
      'import type { SourceContent } from "./content.ts";',
      "declare const content: SourceContent;",
      "declare const key: string;",
      "declare const count: number;",
      'declare const kind: "a" | "b";',
      "export function f(report: (m: string) => void, error: unknown) {",
      "  report(`${content.label} holds ${count} rows of ${kind}`);",
      "  report(`the key ${key} is gone`);",
      '  report("the content " + content.source);',
      "  const where = `${content.asset.url.href}'s push`;",
      "  throw new TypeError(key);",
      "}",
    ].join("\n");
    const program = sourceProgram([path], { path, text });
    expect(sourceMessageLeaks(program, path)).toEqual([
      "8: key",
      "9: content.source",
      "10: content.asset.url.href",
      "11: key",
    ]);
  });
});

/**
 * Rule 4 of the content-source seam: a record keyed by outside strings (a
 * batch's `properties` or `columns`, a sample's `values`, a patch's
 * `properties`) is read through `own` (src/source/records.ts) and made from
 * entries, so a key like `__proto__` reaches only its own property. Any
 * other computed read or write of a string-keyed record under src/source/
 * is named by its line, but what this table lists, each with its reason.
 */
const SOURCE_RECORD_ALLOWED: Readonly<Record<string, string>> = {
  "content.ts: w[method]":
    "a DrawSink setter the engine names (DRAW_SETTERS), looked up on the world's prototype",
  "content.ts: w[property]":
    "a DrawSink method its source calls, looked up on the world (the proxy's get); nothing is written",
};

export function sourceRecordAccesses(
  program: ts.Program,
  file: string,
): string[] {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file)!;
  const name = relative(join(src, "source"), file).replaceAll("\\", "/");
  const out: string[] = [];
  const keyed = (type: ts.Type): boolean => {
    const t = checker.getNonNullableType(type);
    return t.isUnion()
      ? t.types.some(keyed)
      : t.getStringIndexType() !== undefined;
  };
  const numeric = (type: ts.Type): boolean =>
    (checker.getNonNullableType(type).flags & ts.TypeFlags.NumberLike) !== 0;
  const visit = (n: ts.Node) => {
    if (
      ts.isElementAccessExpression(n) &&
      keyed(checker.getTypeAtLocation(n.expression)) &&
      !numeric(checker.getTypeAtLocation(n.argumentExpression))
    ) {
      const text = n.getText(source);
      if (
        !(name === "records.ts" && text === "record[name]") &&
        !Object.hasOwn(SOURCE_RECORD_ALLOWED, `${name}: ${text}`)
      ) {
        const line = source.getLineAndCharacterOfPosition(
          n.getStart(source),
        ).line;
        out.push(`${line + 1}: ${text}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  return out;
}

describe("the content-source seam reads outside-keyed records through own()", () => {
  it("no computed access under src/source/ reaches a string-keyed record but own()'s", () => {
    const paths = files(join(src, "source"), /\.ts$/);
    const program = sourceProgram(paths);
    const found = paths.flatMap((path) =>
      sourceRecordAccesses(program, path).map(
        (hit) => `${relative(repo, path).replaceAll("\\", "/")}:${hit}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it("its detector flags each by line: a read, a write, an optional read, through a union", () => {
    const path = join(src, "source", "planted.ts");
    const text = [
      'import type { FeatureBatch, SampleBatch } from "./types.ts";',
      'import { own } from "./records.ts";',
      "declare const batch: FeatureBatch;",
      "declare const samples: SampleBatch;",
      "declare const name: string;",
      "export function f(out: Record<string, number>, list: number[]) {",
      "  const column = batch.properties?.[name];",
      "  out[name] = 1;",
      "  const values = samples.values![name];",
      "  const fine = own(batch.properties, name) ?? list[0];",
      "  return [column, values, fine];",
      "}",
    ].join("\n");
    const program = sourceProgram([path], { path, text });
    expect(sourceRecordAccesses(program, path)).toEqual([
      "7: batch.properties?.[name]",
      "8: out[name]",
      "9: samples.values![name]",
    ]);
  });
});

describe("render features sit in the renderer tier (CS-848)", () => {
  const CONTRACT =
    /^(?:RenderFeature|RenderFeatureContext|RenderFeatureInstance|RenderFeaturePassRegistrar)$/;

  it("a render feature's file is in the renderer tier", () => {
    // Core files whose code refers to the contract's types, not in a comment,
    // a string or a property's key (the protocol table lists names as keys).
    const names = (path: string): boolean => {
      const source = ts.createSourceFile(
        path,
        readFileSync(path, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      let named = false;
      const visit = (node: ts.Node): void => {
        // A reference: in a type, an import or an export, not a property's key.
        if (
          ts.isIdentifier(node) &&
          CONTRACT.test(node.text) &&
          (ts.isTypeReferenceNode(node.parent) ||
            ts.isImportSpecifier(node.parent) ||
            ts.isExportSpecifier(node.parent) ||
            ts.isExpressionWithTypeArguments(node.parent) ||
            ts.isQualifiedName(node.parent))
        ) {
          named = true;
        }
        if (!named) {
          ts.forEachChild(node, visit);
        }
      };
      visit(source);
      return named;
    };
    const found = files(src, /\.ts$/)
      .filter(names)
      .map((path) => relative(src, path).replaceAll("\\", "/"));
    // A positive control: the contract's own module is found.
    expect(found).toContain("render/features/feature.ts");
    expect(
      found.filter(
        (path) => !path.startsWith("render/") && path !== "index.ts",
      ),
    ).toEqual([]);
  });

  it("no source's content half imports one: by path, or by name through the entry", () => {
    const names = renderFeatureExports();
    expect(names).toEqual(
      expect.arrayContaining([
        "RenderFeature",
        "RenderFeatureContext",
        "registerRenderFeature",
        "splatPick",
      ]),
    );
    for (const name of names) {
      expect(SOURCE_REFUSED_NAMES.has(name)).toBe(true);
    }
    const found = sourceModuleFiles().flatMap((path) =>
      sourceSeamBypasses(path, readFileSync(path, "utf8")).map(
        (hit) => `${relative(repo, path).replaceAll("\\", "/")}:${hit}`,
      ),
    );
    expect(found).toEqual([]);
    // A planted import of each kind is flagged; the source seam's own types aren't.
    const file = join(src, "source", "sample.ts");
    const plant = [
      'import type { RenderFeature } from "@cesium/core";',
      'import { registerRenderFeature } from "../index.ts";',
      'import { splatPick } from "../render/features/splatPick.ts";',
      'import type { SplatSample as S } from "cesium";',
      'import type { CustomRows } from "./types.ts";',
    ].join("\n");
    expect(sourceSeamBypasses(file, plant)).toEqual([
      "1: RenderFeature from @cesium/core",
      "2: registerRenderFeature from ../index.ts",
      "3: ../render/features/splatPick.ts",
      "4: SplatSample from cesium",
    ]);
  });
});

/**
 * The trust boundary's seam (CS-1188, docs/design/trust-boundary.md): what
 * `SourceRuntime.host` hands a source. Every function written in it, or in
 * a function of runtime.ts whose name ends in `Inlets`, that takes a
 * parameter is the body (or the refusal handler) of an `inlet(...)` call,
 * so a source's value reaches the engine only as the boundary's copy. Any
 * other is named by its line. What an inlet's body does with its copies
 * isn't read: they are the engine's.
 */
export function inletBypasses(text: string, file = "runtime.ts"): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
  const scopes: ts.Node[] = [];
  const find = (n: ts.Node) => {
    if (
      ts.isMethodDeclaration(n) &&
      n.name.getText(source) === "host" &&
      n.body
    ) {
      scopes.push(n.body);
    } else if (
      ts.isFunctionDeclaration(n) &&
      n.name &&
      /Inlets$/.test(n.name.text) &&
      n.body
    ) {
      scopes.push(n.body);
    }
    ts.forEachChild(n, find);
  };
  find(source);
  if (scopes.length === 0) {
    return ["0: no host method"];
  }
  const out: string[] = [];
  const isInletCall = (n: ts.Node): n is ts.CallExpression =>
    ts.isCallExpression(n) &&
    ts.isIdentifier(n.expression) &&
    n.expression.text === "inlet";
  const visit = (n: ts.Node) => {
    if (isInletCall(n)) {
      // Its spec is the engine's; its body and its options' refusal
      // handler take copies (CS-1512's `inlet(spec, body, options)`).
      n.arguments.slice(0, 1).forEach(visit);
      return;
    }
    if (
      (ts.isArrowFunction(n) ||
        ts.isFunctionExpression(n) ||
        ts.isMethodDeclaration(n) ||
        ts.isFunctionDeclaration(n)) &&
      n.parameters.length > 0
    ) {
      const line = source.getLineAndCharacterOfPosition(
        n.getStart(source),
      ).line;
      out.push(`${line + 1}: ${n.getText(source).split("\n")[0]!.trim()}`);
    }
    ts.forEachChild(n, visit);
  };
  scopes.forEach(visit);
  return out;
}

/**
 * The sinks a source gets, by property (CS-556's review): every member of
 * the `sinks` literal in `SourceRuntime.host` but `draws` (CS-1189's) is an
 * `inlet(...)` or `rowSinkInlets(...)` call, or a choice between them and
 * `refusingModels`, the outside kinds' model sink, which reads nothing. A
 * sink handed over by reference (`models: opened.models`) passes
 * `inletBypasses`, since it writes no function, so this names it by line.
 */
export function sinkMemberBypasses(
  text: string,
  file = "runtime.ts",
): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
  let literal: ts.ObjectLiteralExpression | undefined;
  const find = (n: ts.Node) => {
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.name.text === "sinks" &&
      n.initializer &&
      ts.isObjectLiteralExpression(n.initializer)
    ) {
      literal = n.initializer;
    }
    ts.forEachChild(n, find);
  };
  find(source);
  if (!literal) {
    return ["0: no sinks literal"];
  }
  const ok = (e: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(e)) {
      return ok(e.expression);
    }
    if (ts.isConditionalExpression(e)) {
      return ok(e.whenTrue) && ok(e.whenFalse);
    }
    if (ts.isIdentifier(e)) {
      return e.text === "refusingModels";
    }
    return (
      ts.isCallExpression(e) &&
      ts.isIdentifier(e.expression) &&
      (e.expression.text === "inlet" || e.expression.text === "rowSinkInlets")
    );
  };
  const out: string[] = [];
  for (const member of literal.properties) {
    const name = member.name?.getText(source);
    if (name === "draws") {
      continue;
    }
    if (!ts.isPropertyAssignment(member) || !ok(member.initializer)) {
      const line = source.getLineAndCharacterOfPosition(
        member.getStart(source),
      ).line;
      out.push(`${line + 1}: ${member.getText(source).split("\n")[0]!.trim()}`);
    }
  }
  return out;
}

describe("the trust boundary's seam: what SourceRuntime.host hands a source (CS-1188)", () => {
  it("every sink but draws is an inlet, or the outside kinds' refusing model sink", () => {
    const text = readFileSync(join(src, "source", "runtime.ts"), "utf8");
    expect(sinkMemberBypasses(text)).toEqual([]);
  });

  it("its sink detector names a sink handed over by reference, by line", () => {
    const text = [
      "const sinks = {",
      "  draws: content.drawSink,",
      "  models: opened.models,",
      "  images: rowSinkInlets(P, rows.images),",
      "  points: opened.models ? rowSinkInlets(P, x) : refusingModels,",
      "  features: rows.features,",
      "  custom: inlet(S, (f: string) => rowSinkInlets(P, rows.custom(f))),",
      "  other: cond ? rowSinkInlets(P, x) : elsewhere,",
      "};",
    ].join("\n");
    expect(sinkMemberBypasses(text)).toEqual([
      "3: models: opened.models",
      "6: features: rows.features",
      "8: other: cond ? rowSinkInlets(P, x) : elsewhere",
    ]);
    expect(sinkMemberBypasses("const x = 1;")).toEqual(["0: no sinks literal"]);
  });

  it("every function host() writes for a source is an inlet: none reads a source's value but through the boundary", () => {
    const text = readFileSync(join(src, "source", "runtime.ts"), "utf8");
    expect(text).toMatch(/private host\(/);
    expect(text).toMatch(/function rowSinkInlets</);
    expect(inletBypasses(text)).toEqual([]);
  });

  it("its detector names each bypass by line: a method, an arrow, a helper's, and leaves inlet bodies alone", () => {
    const text = [
      "class R {",
      "  private host(opened: unknown) {",
      "    return {",
      "      want: (want: unknown) => client.want(want),",
      "      settle: inlet(S, (key: string) => client.settle(key), { refused: (r: unknown) => r }),",
      "      changed(change: unknown) { push(change); },",
      "      get resident() { return 0; },",
      "      sinks: { custom: inlet(S, (f: string) => [f].map((x) => x)) },",
      "    };",
      "  }",
      "}",
      "function rowSinkInlets(sink: unknown) {",
      "  return { put: (batch: unknown) => sink.put(batch) };",
      "}",
      "function other(x: unknown) { return (y: unknown) => y; }",
    ].join("\n");
    expect(inletBypasses(text)).toEqual([
      "4: (want: unknown) => client.want(want)",
      "6: changed(change: unknown) { push(change); }",
      "13: (batch: unknown) => sink.put(batch)",
    ]);
    expect(inletBypasses("class R {}")).toEqual(["0: no host method"]);
  });
});

describe("render features from outside the engine", () => {
  // Where a module outside the engine lives: the examples, the other
  // packages, and the tests' own outside features.
  const roots = [
    join(repo, "examples"),
    ...["cesium", "crs", "frames", "measure", "time", "ui"].map((name) =>
      join(repo, "packages", name, "src"),
    ),
    join(repo, "test", "renderFeatures"),
  ];
  const sample = join(repo, "test", "renderFeatures", "sampleFeature.ts");
  let program: ReturnType<typeof featureProgram>;
  let features: string[];
  beforeAll(() => {
    const scanned = roots.flatMap((r) => files(r, /\.ts$/));
    program = featureProgram(scanned);
    features = scanned.filter((path) =>
      isFeatureModule(program, program.getSourceFile(path)!),
    );
  }, 300_000);

  it("finds every render feature module, by the context's type however it's imported", () => {
    // A positive control: the sample is found, so an empty scan isn't a pass by mistake.
    expect(features).toContain(sample);
    // And the features that name only the contract's types (CS-848).
    for (const name of ["rowsFeature.ts", "splatFeature.ts"]) {
      expect(features).toContain(join(repo, "test", "renderFeatures", name));
    }
  });

  it("reach the GPU only through their context", () => {
    const violations: string[] = [];
    for (const path of features) {
      const where = relative(repo, path).replaceAll("\\", "/");
      for (const found of featureBypasses(
        program,
        program.getSourceFile(path)!,
      )) {
        violations.push(`${where}:${found}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("write no draw record, no seam's GPU table, issue no content draw and bind no buffer", () => {
    const violations: string[] = [];
    for (const path of features) {
      const where = relative(repo, path).replaceAll("\\", "/");
      const text = readFileSync(path, "utf8");
      for (const line of recordWritesOutsideSeam(text)) {
        violations.push(`${where}:${line} writes a draw record`);
      }
      for (const line of [
        ...seamBufferWrites(text),
        ...seamBufferWrites(text, PLACEMENT_BUFFERS),
      ]) {
        violations.push(`${where}:${line} writes a seam's GPU table`);
      }
      for (const line of contentDraws(text)) {
        violations.push(`${where}:${line} issues a content draw`);
      }
      for (const bind of bufferBinds(text)) {
        violations.push(`${where}: ${bind} binds a vertex or index buffer`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe("lifetime: no table keyed by a node, and no device call ends one (CS-1049 rules 5 and 7, CS-1511)", () => {
  // docs/design/lifetime-and-boundary.md, "The tests": the table check and
  // the device test. The planted files are held in memory, in the same
  // program as the engine's sources, so the hooks build one program.
  const planted = (...parts: string[]): string => join(src, ...parts);
  const NODES = [
    'import type { Engine } from "../scene/Engine.ts";',
    'import type { World } from "../scene/World.ts";',
    'import type { View } from "../scene/View.ts";',
    'import type { ViewLink } from "../scene/ViewLink.ts";',
    'import type { Tileset3D } from "../streaming/Tileset3D.ts";',
    'import type { Globe } from "../globe/Globe.ts";',
    'import type { CanvasTarget, RenderTarget } from "../scene/renderTarget.ts";',
  ];
  const tables = planted("render", "plantedTables.ts");
  const fine = planted("scene", "plantedFineTables.ts");
  const local = planted("render", "plantedLocalView.ts");
  const ENDS = [
    ...NODES,
    "export function end(engine: Engine, world: World, view: View, link: ViewLink, buffer: GPUBuffer, target: CanvasTarget) {",
    "  view.dispose();",
    "  world.destroy();",
    "  engine.removeWorld(world);",
    "  engine.unlink(link);",
    "  buffer.destroy();",
    "  target.dispose();",
    "}",
  ].join("\n");
  const virtual: Record<string, string> = {
    [tables]: [
      ...NODES,
      "export class Planted {",
      "  private readonly byView: Map<View, number> = new Map();",
      "  private readonly perWorld = new WeakMap<World, string>();",
      "  private readonly tilesets: Set<Tileset3D> = new Set();",
      "  private readonly globes = new WeakSet<Globe>();",
      "  private readonly mixed: Map<View | string, number> = new Map();",
      "  private readonly memo = new WeakMap<object, number>();",
      "  run(view: View, engine: Engine, header: object) {",
      "    this.memo.get(view);",
      "    this.memo.set(engine, 1);",
      "    this.memo.set(header, 2);",
      "    return [this.byView, this.perWorld, this.tilesets, this.globes, this.mixed];",
      "  }",
      "}",
      "export function counts(): number {",
      "  const seen = new Map<View, number>();",
      "  return seen.size;",
      "}",
      "export type RenderTargetUnused = RenderTarget;",
      "export type LinkUnused = ViewLink;",
    ].join("\n"),
    [fine]: [
      'import type { View } from "./View.ts";',
      'import type { RenderTarget } from "./renderTarget.ts";',
      "class Header {}",
      "export class Fine {",
      "  private readonly memo = new WeakMap<object, number>();",
      "  private readonly targets = new Map<RenderTarget, number>();",
      "  private readonly views = new Map<string, View>();",
      "  use(header: Header, target: RenderTarget, view: View) {",
      "    this.memo.set(header, 1);",
      "    this.memo.get(header);",
      "    this.targets.set(target, 1);",
      '    this.views.set("a", view);',
      "  }",
      "}",
    ].join("\n"),
    // A local type named like a node kind isn't one.
    [local]: [
      "class View {",
      "  readonly id = 1;",
      "}",
      "export const byLocalView = new Map<View, number>();",
    ].join("\n"),
    [planted("render", "plantedEnds.ts")]: ENDS,
    [planted("webgl2", "plantedEnds.ts")]: ENDS,
    [planted("scene", "plantedEnds.ts")]: ENDS.replaceAll("../scene/", "./"),
  };
  // Every engine source but declarations and tests, in every directory.
  const core = files(src, /\.ts$/).filter(
    (path) => !path.endsWith(".d.ts") && !/\.test\.ts$/.test(path),
  );
  let program: ts.Program;
  beforeAll(() => {
    program = featureProgram(core, virtual);
  }, HANG_GUARD_MS);

  it("the table detector flags node keys by type and by use, and passes memo tables over non-nodes", () => {
    expect(nodeTables(program, [tables])).toEqual([
      "render/plantedTables.ts:9: Map<View, number>",
      "render/plantedTables.ts:10: new WeakMap<World, string>()",
      "render/plantedTables.ts:11: Set<Tileset3D>",
      "render/plantedTables.ts:12: new WeakSet<Globe>()",
      "render/plantedTables.ts:13: Map<View | string, number>",
      "render/plantedTables.ts:16: this.memo.get(view)",
      "render/plantedTables.ts:17: this.memo.set(engine, 1)",
      "render/plantedTables.ts:23: new Map<View, number>()",
    ]);
    expect(nodeTables(program, [fine, local])).toEqual([]);
  });

  it("the device detector flags a node's end under render/ and webgl2/, not a GPU object's or elsewhere", () => {
    expect(
      deviceEndsNode(
        program,
        ["render", "webgl2", "scene"].map((d) => planted(d, "plantedEnds.ts")),
      ),
    ).toEqual(
      ["render", "webgl2"].flatMap((d) => [
        `${d}/plantedEnds.ts:9: view.dispose()`,
        `${d}/plantedEnds.ts:10: world.destroy()`,
        `${d}/plantedEnds.ts:11: engine.removeWorld(world)`,
        `${d}/plantedEnds.ts:12: engine.unlink(link)`,
      ]),
    );
  });

  it("no table under packages/core/src is keyed by a node kind, by type or by use", () => {
    expect(nodeTables(program, core)).toEqual([]);
  });

  it("no call under render/ or webgl2/ ends a node", () => {
    expect(deviceEndsNode(program, core)).toEqual([]);
  });
});
