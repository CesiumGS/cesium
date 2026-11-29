/**
 * The style stage's outputs, reserved (docs/design/styling-runtime.md,
 * sections 9 and 11; CS-1205). No style stage runs yet. This fixes what it
 * will write and in what order the stages compose, and takes named-value
 * room only for the outputs a draw's style uses, so the public surface can freeze around it
 * (CS-102, CS-531).
 *
 * Node-safe: constants and types only.
 */

/** The types a style output has (WGSL names; `show` is a flag). */
export type StyleOutputType = "vec4f" | "f32" | "bool" | "vec3f";

/** One value the style stage writes and a custom shader reads. */
export interface StyleOutputField {
  readonly name: "color" | "opacity" | "show" | "size" | "offset";
  readonly type: StyleOutputType;
  /** Float components the value takes if it crosses (a flag counts as one). */
  readonly components: number;
  /**
   * Whether it travels from the vertex stage to the fragment stage in the
   * draw's named slots. `show` and `offset` are used by the vertex stage
   * alone (a hidden feature collapses there; an offset moves its vertices),
   * so they take no slot room.
   */
  readonly crosses: boolean;
  /** Its meaning and unit. */
  readonly meaning: string;
}

/**
 * `StyleOutputs`, in the order a style writes them and a custom shader
 * reads them. The order is part of the reservation: a test fails if a name
 * or its place changes.
 */
export const STYLE_OUTPUTS: readonly StyleOutputField[] = Object.freeze([
  {
    name: "color",
    type: "vec4f",
    components: 4,
    crosses: true,
    meaning: "linear-light sRGB, straight alpha (CS-1141)",
  },
  {
    name: "opacity",
    type: "f32",
    components: 1,
    crosses: true,
    meaning: "0 to 1",
  },
  {
    name: "show",
    type: "bool",
    components: 1,
    crosses: false,
    meaning: "false hides the feature",
  },
  {
    name: "size",
    type: "f32",
    components: 1,
    crosses: true,
    meaning: "pixels or meters, as the style says",
  },
  {
    name: "offset",
    type: "vec3f",
    components: 3,
    crosses: false,
    meaning: "meters, in the geometry's local reference frame",
  },
] satisfies readonly StyleOutputField[]);

/**
 * The order the stages compose in: the style stage writes `StyleOutputs`,
 * a custom shader reads them and may override any, then the engine's own
 * stages (`cesiumVertexStage`, `cesiumFragmentStage`) take the result
 * (styling-runtime.md, section 9; CS-1132). Neither the style stage nor
 * a custom shader is trusted more than the other.
 */
export const STAGE_COMPOSITION_ORDER = Object.freeze([
  "style",
  "customShader",
  "engine",
] as const);

/** A style output's name. */
export type StyleOutputName = StyleOutputField["name"];

/**
 * How many components of each named slot the style outputs a draw uses fill,
 * in slot order (the rest of a slot is free for named values). Only an
 * output that crosses to the fragment stage and that the draw's style
 * actually writes takes room; with none used, custom shaders keep all
 * `slots * 4` floats. Used outputs sit first in the slots, in `STYLE_OUTPUTS`
 * order. A slot placement isn't part of the reservation: the names, types
 * and order are.
 *
 * This is the first, simple transport. CS-1421 (the per-draw allocator and its
 * transports, from docs/design/wgsl-input.md) decides the full one, including
 * per-feature columns read by feature ID.
 */
export function styleReservedBySlot(
  slots: number,
  used: readonly StyleOutputName[] = [],
): number[] {
  const filled = new Array<number>(slots).fill(0);
  let slot = 0;
  for (const output of STYLE_OUTPUTS) {
    if (!output.crosses || !used.includes(output.name)) {
      continue;
    }
    // A value never straddles two slots.
    if (filled[slot]! + output.components > 4) {
      slot++;
    }
    filled[slot]! += output.components;
  }
  return filled;
}
