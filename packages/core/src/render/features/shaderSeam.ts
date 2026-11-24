/**
 * A render feature's custom shader and the seams (CS-972): its code shares
 * a module with the engine's surface units, so the check below keeps it to
 * the contract (`readNamed`, `readInstance`, `readFragmentProperty`) and
 * its own uniforms. The render feature context runs it when a draw takes
 * the shader, and the surface's linking runs it again on the units it
 * links (`RenderContext`), reading the very text the device compiles. A
 * `CustomShader`'s units, code and uniforms are fixed once it's made.
 */
import {
  blankComments,
  declarations,
  type LinkedModule,
  type ShaderUnit,
} from "../../shaders/link/index.ts";
import type { CustomShader } from "../../scene/CustomShader.ts";
import {
  UNIFORM_BINDING,
  textureBinding,
  type UniformLayout,
} from "../../scene/uniforms.ts";

/**
 * The engine's tables a custom shader's code shares a module with, and
 * may not name: they are read only through their seams' accessors
 * (`drawRecord`, `placementRow`, `materialTexture`) and the contract's
 * `readNamed`, `readInstance` and `readFragmentProperty`. Group 1 of
 * surface.slang and placement.slang, and group 2's material and property
 * textures; a test pins the list to the Slang.
 */
export const SEAM_TABLES: readonly string[] = Object.freeze([
  "records",
  "items",
  "vertices",
  "materials",
  "clipBoxes",
  "imagery",
  "imagerySampler",
  "placements",
  "pickIndices",
  "baseColorTexture",
  "metallicRoughnessTexture",
  "normalTexture",
  "occlusionTexture",
  "emissiveTexture",
  "baseColorSampler",
  "metallicRoughnessSampler",
  "normalSampler",
  "occlusionSampler",
  "emissiveSampler",
  "propertyTexture0",
  "propertyTexture1",
]);

const TABLES = new RegExp(String.raw`\b(?:${SEAM_TABLES.join("|")})\b`);

/** The group-2 bindings a shader's uniforms take: its values' buffer, and each texture and its sampler. */
function ownBindings(layout: UniformLayout): Set<number> {
  const own = new Set<number>();
  if (layout.bytes > 0) {
    own.add(UNIFORM_BINDING);
  }
  layout.textures.forEach((_, k) => {
    own.add(textureBinding(k));
    own.add(textureBinding(k) + 1);
  });
  return own;
}

/**
 * Where WGSL text, already blanked of comments (`blankComments`), goes
 * around the seams, as "<unit>:<line> <what>": a seam's table named, or a
 * binding declared outside the shader's own uniforms (the world's tables
 * are group 1, a batch's material textures group 2's first ten). Its
 * declarations are scanned from this text, never from a cache.
 */
function textBypasses(
  name: string,
  blanked: string,
  own: ReadonlySet<number>,
): string[] {
  const out: string[] = [];
  // Fails closed where the scanner and WGSL could read the text apart:
  // outside comments, only printable ASCII and WGSL's ASCII blankspace (no
  // U+0085, U+200E, U+200F, U+2028 or U+2029, which WGSL also takes as
  // blankspace and the scanner doesn't).
  const unreadable = /[^\x20-\x7e\t\n\v\f\r]/.exec(blanked);
  if (unreadable) {
    const line = blanked.slice(0, unreadable.index).split("\n").length;
    out.push(`${name}:${line} has a character outside ASCII`);
  }
  blanked.split("\n").forEach((line, i) => {
    const named = TABLES.exec(line);
    if (named) {
      out.push(`${name}:${i + 1} names ${named[0]}`);
    }
  });
  const scanned = declarations(blanked);
  // Every `@group` and `@binding` in the text is on a declaration the
  // scanner read: one it couldn't read is refused, not passed.
  for (const attribute of ["group", "binding"]) {
    const written = blanked.match(
      new RegExp(String.raw`@\s*${attribute}\b`, "g"),
    );
    const read = scanned.filter((d) => d.attributes?.[attribute] !== undefined);
    if ((written?.length ?? 0) !== read.length) {
      out.push(`${name} has a ${attribute} the check can't read`);
    }
  }
  for (const d of scanned) {
    const group = d.attributes?.group;
    if (d.kind !== "var" || group === undefined) {
      continue;
    }
    const binding = Number(d.attributes?.binding);
    if (group !== "2" || !own.has(binding)) {
      out.push(`${name}:${d.line} binds outside its own uniforms`);
    }
  }
  return out;
}

/**
 * Where a shader's units go around the seams, each read from its code as
 * the compiler reads it (WGSL's comments, `blankComments`). Every unit
 * counts, the generated ones too. In the engine's words only; empty when
 * none does.
 */
export function unitSeamBypasses(
  units: readonly ShaderUnit[],
  layout: UniformLayout,
): string[] {
  const own = ownBindings(layout);
  return units.flatMap((unit) =>
    textBypasses(unit.name, blankComments(unit.code), own),
  );
}

/** `unitSeamBypasses` over a shader's units and its uniforms. */
export function shaderSeamBypasses(shader: CustomShader): string[] {
  return unitSeamBypasses(shader.units, shader.uniformLayout);
}

/**
 * Where the shader's part of a linked module goes around the seams, read
 * from the module's own `code`, the text the device compiles: blanked of
 * comments as a whole, so a comment a unit leaves open reads as it
 * compiles, then each of the shader's units' spans scanned.
 */
export function linkedSeamBypasses(
  linked: LinkedModule,
  shader: CustomShader,
): string[] {
  const own = ownBindings(shader.uniformLayout);
  const blanked = blankComments(linked.code);
  const units = new Set(shader.units);
  const spans = linked.spans.filter((span) => units.has(span.unit));
  // Each of its units once: a module that doesn't hold them isn't checked by them.
  if (
    spans.length !== units.size ||
    new Set(spans.map((s) => s.unit)).size !== units.size
  ) {
    return ["the linked module doesn't hold the shader's units as made"];
  }
  return spans.flatMap((span) =>
    textBypasses(span.unit.name, blanked.slice(span.start, span.end), own),
  );
}

/** Shaders a render feature's draws took: the surface's linking checks them again. */
const featureShaders = new WeakSet<CustomShader>();

/** Marks `shader` as a render feature's. */
export function markFeatureShader(shader: CustomShader): void {
  featureShaders.add(shader);
}

/** Whether a render feature's draws took `shader`. */
export function isFeatureShader(shader: CustomShader): boolean {
  return featureShaders.has(shader);
}

/**
 * For the surface's linking, before the module goes to the device: refused
 * when `shader` is a render feature's and its part of `linked.code` goes
 * around the seams.
 */
export function checkLinkedModule(
  shader: CustomShader | undefined,
  linked: LinkedModule,
): void {
  if (shader === undefined || !featureShaders.has(shader)) {
    return;
  }
  const bypasses = linkedSeamBypasses(linked, shader);
  if (bypasses.length > 0) {
    throw new Error(
      `A render feature's shader goes around the seams (${bypasses.join("; ")}).`,
    );
  }
}
