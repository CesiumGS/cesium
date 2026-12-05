/**
 * The render feature seam's inlets beyond its context (CS-848, CS-1512):
 * the registrar a feature adds its passes with, and the handle of a post
 * stage the engine built for it. Each is made by the trust boundary's
 * `inlet` (`../../boundary/`) from the schemas here, so a feature's value is
 * read once into a copy the engine owns, and its outcome is an annotation
 * on its schema (CS-1049's rule 9): its byte budget, what a refusal does,
 * what a call after its container ends does, and its apply rule.
 * docs/design/trust-boundary.md's table is generated from them.
 *
 * A registrar's container is the `register` call it was handed to; a stage
 * handle's is the feature's registration. What a schema can't say (that a
 * pass declares its slot's targets, that its draws are its own and still
 * in the world) `checkPass` checks on the copy.
 */
import {
  annotate,
  s,
  type InletSpec,
  type Outcome,
  type Schema,
} from "../../boundary/schema.ts";
import { isFeatureDraw } from "./context.ts";
import {
  MAX_PASS_DRAWS,
  MAX_STAGE_BYTES,
  MAX_STAGE_UNIFORMS,
  MAX_UNIFORM_NUMBERS,
  RENDER_FEATURE_POST_SLOTS,
  RENDER_FEATURE_SCENE_SLOTS,
} from "./feature.ts";

/**
 * Most bytes one pass copies at `add`: its stage's text (`MAX_STAGE_BYTES`,
 * which `checkPass` holds the stage's kind, label, WGSL and uniform names
 * to) and 64 KiB for its slot, name, targets and uniform values.
 */
export const MAX_PASS_BYTES = MAX_STAGE_BYTES + 64 * 1024;
/** Most bytes one `setUniform` copies: a name of 2 048 UTF-16 code units and a `mat4x4f` of float64s. */
export const MAX_SET_UNIFORM_BYTES = 4096 + MAX_UNIFORM_NUMBERS * 8;

/** A refusal throws to the feature, and so does a call after its container ends. */
const THROWS = { refusal: "throw", afterEnd: "throw" } as const;

/** What a pass declares it reads or writes: its slot's, which `checkPass` checks. */
const TARGETS = s.array(s.string({ values: ["color", "depth", "ids"] }), 3);
/** A uniform's value: a number, or at most a `mat4x4f`'s numbers. */
const NUMBERS = s.oneOf(
  s.number(),
  s.array(s.number(), MAX_UNIFORM_NUMBERS),
  s.typedArray(
    ["Float32Array", "Float64Array", "Int32Array", "Uint32Array"],
    MAX_UNIFORM_NUMBERS,
  ),
);
/** A draw handle the feature's context made, kept by reference. */
const DRAW = s.brand("a draw a render feature's context made", isFeatureDraw);
/** A post pass's stage: plain options, which the engine builds a `PostStage` from. */
const STAGE = s.record(
  { kind: s.string(), label: s.string(), shader: s.string() },
  {
    uniforms: s.dictionary(
      s.record({ type: s.string() }, { value: NUMBERS }),
      MAX_STAGE_UNIFORMS,
    ),
  },
);

/** What each scene slot does with a pass. */
const SCENE_APPLY: Readonly<Record<string, string>> = {
  opaque:
    "its draws are drawn with the surfaces in this view from this tick, writing color, depth and the ID target and casting shadows, until the feature is asked for its passes again",
  translucent:
    "its draws are sorted with the blended surfaces in this view from this tick, depth-tested against the opaque ones, until the feature is asked for its passes again",
  ground:
    "refused by name: the engine has no pass that draws onto receivers yet (the globe's imagery compositing, CS-555, brings it)",
  overlay:
    "refused by name: the engine has no pass that draws over the scene, after tone mapping, yet",
};

/** A slot's case: its slot, name and targets, and what `fields` add. */
const slotCase = (
  slot: string,
  outcome: Outcome,
  fields: Readonly<Record<string, Schema>>,
) =>
  annotate(
    s.record(
      { slot: s.literal(slot), name: s.string({ nonEmpty: true }), ...fields },
      { reads: TARGETS, writes: TARGETS },
    ),
    outcome,
  );

/** A pass (`RenderFeaturePass`), tagged by its slot. */
const PASS: Schema = s.tagged("slot", {
  ...Object.fromEntries(
    RENDER_FEATURE_SCENE_SLOTS.map((slot) => [
      slot,
      slotCase(
        slot,
        { ...THROWS, bytes: MAX_PASS_BYTES, apply: SCENE_APPLY[slot]! },
        { draws: s.array(DRAW, MAX_PASS_DRAWS) },
      ),
    ]),
  ),
  ...Object.fromEntries(
    RENDER_FEATURE_POST_SLOTS.map((slot) => [
      slot,
      slotCase(
        slot,
        {
          ...THROWS,
          bytes: MAX_PASS_BYTES,
          apply: `the engine builds a post stage from its options (or keeps the one it built for the same options) and runs it in this view's chain, after the view's own stages of the ${slot} slot, from this tick; \`add\` returns its handle`,
        },
        { stage: STAGE },
      ),
    ]),
  ),
});

/** The registrar's and the stage handle's inlets. */
export const FEATURE_INLETS = {
  add: {
    name: "RenderFeaturePassRegistrar.add",
    parameters: [{ name: "pass", schema: PASS }],
    outcome: {
      ...THROWS,
      bytes: MAX_PASS_BYTES,
      apply:
        "the pass is the view's from this tick, until the feature is asked for its passes again; a refusal leaves the feature no passes in that view",
    },
  },
  setUniform: {
    name: "RenderFeatureStageHandle.setUniform",
    parameters: [
      { name: "name", schema: s.string() },
      { name: "value", schema: NUMBERS },
    ],
    outcome: {
      ...THROWS,
      bytes: MAX_SET_UNIFORM_BYTES,
      apply: "the stage's value in every view it's in, from the next tick",
    },
  },
  setEnabled: {
    name: "RenderFeatureStageHandle.setEnabled",
    parameters: [{ name: "enabled", schema: s.boolean() }],
    outcome: {
      ...THROWS,
      bytes: 0,
      apply: "whether the stage runs in every view it's in, from the next tick",
    },
  },
} as const satisfies Readonly<Record<string, InletSpec>>;
