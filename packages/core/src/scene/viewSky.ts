// The sky's inputs as a view sees them (plan 5c's call 8). The engine keeps
// the sun, the stars' rotation and the Moon in the Earth anchor's axes (5a's
// call 30); a view shades in its body anchor's axes (5a's call 18). A view on
// the Earth reads the engine's own arrays; a view on another body reads them
// turned into its axes, per view, in float64. 5e replaces this with a sky
// per body.
import { shownWorld } from "./shownWorld.ts";
import * as m4 from "../math/mat4.ts";
import * as v3 from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { EARTH, MOON, bodyKey } from "./Body.ts";
import { defaultMoonAxes } from "./lightSources.ts";
import type { View } from "./View.ts";
import { SlotKey } from "./containment.ts";

/**
 * The sky's inputs in one view's shading axes. An `Engine`'s (`skyInputs`)
 * are in the Earth anchor's axes.
 */
export interface ViewSkyInputs {
  /** Toward the sun, unit length. */
  readonly sunDirection: Vec3;
  /** The celestial frame's rotation to the shading axes, row-major 3 × 3. */
  readonly icrfToFixed: Float64Array;
  /** The Moon's center, m; undefined: no Moon in this sky. */
  readonly moonPosition: Float64Array | undefined;
  /** The Moon's axes (`Engine.moonAxes`); undefined: its default axes. */
  readonly moonAxes: Float64Array | undefined;
}

/** A view's own inputs, when they are turned. */
interface Turned {
  sunDirection: Vec3;
  icrfToFixed: Float64Array;
  moonPosition: Float64Array | undefined;
  moonAxes: Float64Array | undefined;
  /** What `moonPosition` and `moonAxes` point at when the view has a Moon. */
  readonly moon: Float64Array;
  readonly axes: Float64Array;
}

const EARTH_KEY = bodyKey(EARTH);
const MOON_KEY = bodyKey(MOON);
/** A view's turned sky inputs, on the view (rule 5), reused each call. */
const TURNED = new SlotKey<Turned>("turned sky inputs");
const scratchBody = new Float64Array(16);
const scratchBodyInverse = m4.mat4();
const scratchEarth = new Float64Array(16);
const scratchToShading = m4.mat4();
const scratchMeridian = v3.vec3();
const scratchNorth = v3.vec3();
const scratchMoon = v3.vec3();

/** `out` = the rotation part of `m` (column-major 4 × 4) times `v`. */
function rotate(
  out: Float64Array,
  at: number,
  m: Float64Array,
  v: ArrayLike<number>,
  from: number,
): void {
  const x = v[from]!,
    y = v[from + 1]!,
    z = v[from + 2]!;
  out[at] = m[0]! * x + m[4]! * y + m[8]! * z;
  out[at + 1] = m[1]! * x + m[5]! * y + m[9]! * z;
  out[at + 2] = m[2]! * x + m[6]! * y + m[10]! * z;
}

/**
 * The sky's inputs (`engine`'s, in the Earth anchor's axes) in `view`'s
 * shading axes: turned by the rotation part of `anchorPlacement(view.
 * bodyAnchor)⁻¹ · anchorPlacement(earthAnchor)`, with the Moon's center
 * re-expressed in the view's body anchor. A view whose body anchor is the
 * Earth's (or, with no anchors, the table's root as the Earth's is) gets
 * `engine` itself: the same arrays, the same floats. A view on the Moon has
 * no Moon in its sky. The result is the view's, reused by its next call.
 */
export function viewSkyInputs(
  view: View,
  { skyInputs: engine }: { readonly skyInputs: ViewSkyInputs },
): ViewSkyInputs {
  const anchor = view.bodyAnchor;
  const earth = shownWorld(view).findBodyAnchor(EARTH_KEY);
  const onMoon = bodyKey(view.body) === MOON_KEY;
  if (anchor === earth && !onMoon) {
    return engine;
  }
  let out = view.slots.get(TURNED);
  if (!out) {
    out = {
      sunDirection: v3.vec3(),
      icrfToFixed: new Float64Array(9),
      moonPosition: undefined,
      moonAxes: undefined,
      moon: new Float64Array(3),
      axes: new Float64Array(6),
    };
    view.slots.set(TURNED, out);
  }
  // Shading axes ← the Earth anchor's.
  const m = m4.multiply(
    scratchToShading,
    m4.invertAffine(
      scratchBodyInverse,
      view.anchorPlacement(anchor, scratchBody),
    ),
    view.anchorPlacement(earth, scratchEarth),
  );
  rotate(out.sunDirection, 0, m, engine.sunDirection, 0);
  // Row-major: each column of icrfToFixed is a celestial axis in the
  // Earth anchor's axes; turn each.
  const r = engine.icrfToFixed;
  for (let j = 0; j < 3; j++) {
    const x = r[j]!,
      y = r[3 + j]!,
      z = r[6 + j]!;
    for (let i = 0; i < 3; i++) {
      out.icrfToFixed[i * 3 + j] = m[i]! * x + m[4 + i]! * y + m[8 + i]! * z;
    }
  }
  const moon = engine.moonPosition;
  if (onMoon || !moon) {
    out.moonPosition = undefined;
    out.moonAxes = undefined;
    return out;
  }
  v3.set(scratchMoon, moon[0]!, moon[1]!, moon[2]!);
  m4.transformPoint(scratchMoon, m, scratchMoon);
  out.moon.set(scratchMoon);
  // Its axes as the Earth sees them (given, or the default from where it
  // is), turned: the default can't be made from the turned center, which
  // isn't measured from the Earth's.
  const axes = engine.moonAxes;
  if (axes) {
    rotate(out.axes, 0, m, axes, 0);
    rotate(out.axes, 3, m, axes, 3);
  } else {
    defaultMoonAxes(moon, r, scratchMeridian, scratchNorth);
    rotate(out.axes, 0, m, scratchMeridian, 0);
    rotate(out.axes, 3, m, scratchNorth, 0);
  }
  out.moonPosition = out.moon;
  out.moonAxes = out.axes;
  return out;
}
