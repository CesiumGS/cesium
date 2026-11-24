/**
 * A render feature's custom shader and the seams (CS-972): its code shares
 * a module with the engine's surface units, so the check below keeps it to
 * the contract (`readNamed`, `readInstance`, `readFragmentProperty`) and
 * its own uniforms. The render feature context runs it when a draw takes
 * the shader, and the surface's linking runs it again on the units it
 * links (`RenderContext`), so what was checked is what's linked: a
 * `CustomShader`'s units and code are fixed once it's made.
 */
import { blankComments, type ShaderUnit } from "../../shaders/link/index.ts";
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
 * Where a shader's units go around the seams, read as the compiler reads
 * them (comments blanked by the linker's own `blankComments`): a seam's
 * table named, or a binding declared outside the shader's own uniforms (the
 * world's tables are group 1, a batch's material textures group 2's first
 * ten). Every unit counts, the generated ones too. Each finding is
 * "<unit>:<line> <what>", in the engine's words only. Empty when it doesn't.
 */
export function unitSeamBypasses(
  units: readonly ShaderUnit[],
  layout: UniformLayout,
): string[] {
  const out: string[] = [];
  const own = ownBindings(layout);
  for (const unit of units) {
    blankComments(unit.code)
      .split("\n")
      .forEach((line, i) => {
        const named = TABLES.exec(line);
        if (named) {
          out.push(`${unit.name}:${i + 1} names ${named[0]}`);
        }
      });
    for (const d of unit.declarations) {
      const group = d.attributes?.group;
      if (d.kind !== "var" || group === undefined) {
        continue;
      }
      const binding = Number(d.attributes?.binding);
      if (group !== "2" || !own.has(binding)) {
        out.push(`${unit.name}:${d.line} binds outside its own uniforms`);
      }
    }
  }
  return out;
}

/** `unitSeamBypasses` over a shader's units and its uniforms. */
export function shaderSeamBypasses(shader: CustomShader): string[] {
  return unitSeamBypasses(shader.units, shader.uniformLayout);
}

/** Shaders a render feature's draws took: the surface's linking checks them again. */
const featureShaders = new WeakSet<CustomShader>();

/** Marks `shader` as a render feature's. */
export function markFeatureShader(shader: CustomShader): void {
  featureShaders.add(shader);
}

/**
 * For the surface's linking: the units it links for `shader`, refused when
 * they're a render feature's shader's and go around the seams.
 */
export function checkLinkedUnits(
  shader: CustomShader | undefined,
  units: readonly ShaderUnit[],
): void {
  if (shader === undefined || !featureShaders.has(shader)) {
    return;
  }
  const bypasses = unitSeamBypasses(units, shader.uniformLayout);
  if (bypasses.length > 0) {
    throw new Error(
      `A render feature's shader goes around the seams (${bypasses.join("; ")}).`,
    );
  }
}
