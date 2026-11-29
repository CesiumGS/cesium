// The viewer-input interface the styling runtime reads (CS-1206,
// docs/design/styling-runtime.md, section 4.3): every value a viewer hands a
// style, declared with its name, IR type, unit, rate, cadence and side. The
// runtime plans against this declaration, so it re-runs only what a changed
// input affects, and refuses a style that reads an input this viewer doesn't
// supply, by name.
//
// It is versioned as the IR's JSON form is (`ir/FORMAT.md`, "Versioning"):
// `cesium-viewer-inputs/<major>.<minor>`. A minor only adds entries or
// optional fields and never changes what a released entry means; a reader
// refuses another major, and in 0.x (experimental) any other version, naming
// both. An entry's `since` is the version that added it.
//
// It is the engine's side of a contract with the runtime, not application
// API: nothing here is exported from the package's entry points yet. The API
// review (CS-102) settles its public form.
import { RATES, type Rate, type Type } from "../ir/types.ts";

/** This build's version of the declaration: what `VIEWER_INPUTS` declares. */
export const VIEWER_INPUTS_VERSION = "cesium-viewer-inputs/0.1";

/**
 * When an input changes, so the runtime knows what to re-run. A tick is one
 * pass of the engine loop.
 *
 * - `load`: when content (a terrain tile, a tile's features) loads or
 *   unloads.
 * - `cameraMove`: when a view's camera or viewport changes.
 * - `tick`: possibly every tick (the scene clock).
 * - `write`: when an application or a runtime job writes it (per-feature
 *   state columns, CS-1108).
 */
export type Cadence = "load" | "cameraMove" | "tick" | "write";

/**
 * Where the viewer supplies an input: on the CPU (a value, or a column a
 * job reads), on the GPU (a uniform, a buffer or a texture a shader reads),
 * or both.
 */
export type InputSide = "cpu" | "gpu" | "both";

/**
 * An input's unit. Units are IR types (CS-1139): a style that reads an
 * input in another unit is refused by name, never converted silently.
 *
 * - `none`: no unit (a unit vector's components, a flag, an index).
 * - `ratio`: a dimensionless ratio (a map scale's denominator).
 * - `metersPerMeter`: a slope, meters of height per meter of ground.
 *
 * This list stands in for the IR's unit types until CS-1139 builds them
 * (today's IR has none, `ir/FORMAT.md`). When it does, the two lists
 * become one: these names are to be read as that list's, not as a second
 * vocabulary.
 */
export type InputUnit =
  | "none"
  | "ratio"
  | "meters"
  | "radians"
  | "seconds"
  | "pixels"
  | "metersPerPixel"
  | "metersPerMeter";

/** One input a viewer supplies to styles. */
export interface ViewerInput {
  /** Dotted, lower camel case: `view.metersPerPixel`, `terrain.height`. */
  readonly name: string;
  /** Its IR type (`ir/types.ts`). */
  readonly type: Type;
  readonly unit: InputUnit;
  /**
   * What the value is measured from or in, where its unit alone doesn't
   * say: a datum, a reference frame or a time scale.
   */
  readonly reference?: string;
  /** Where it varies: the IR's rate (`ir/rates.ts`). */
  readonly rate: Rate;
  /** When it changes. */
  readonly cadence: Cadence;
  readonly where: InputSide;
  /** The declaration version that added it. */
  readonly since: string;
  /** What it is, in a sentence, for the spec and for refusals. */
  readonly description: string;
}

/**
 * A family of inputs whose members the content declares: per-feature state
 * columns are `state.<column>`, each typed by its column's declaration
 * (CS-338). The family fixes the rate, cadence and side; each member's type
 * and unit come from the content.
 */
export interface ViewerInputFamily {
  /** Ends with a dot: `state.`. */
  readonly prefix: string;
  readonly rate: Rate;
  readonly cadence: Cadence;
  readonly where: InputSide;
  readonly since: string;
  readonly description: string;
}

/** Everything a viewer supplies, at one version. */
export interface ViewerInputDeclaration {
  /** `cesium-viewer-inputs/<major>.<minor>`. */
  readonly version: string;
  readonly inputs: readonly ViewerInput[];
  readonly families: readonly ViewerInputFamily[];
}

/**
 * The OGC standardized rendering pixel, 0.28 mm on paper (OGC 05-077r4,
 * Symbology Encoding): what turns meters per pixel into a map scale.
 */
export const STANDARD_PIXEL_METERS = 0.00028;

const V01 = "cesium-viewer-inputs/0.1";

/**
 * Cesium 2.0's declaration: its first entries are the camera, view scale,
 * time, terrain heights and gradients, and the per-feature state columns.
 * A released entry never changes; a later minor only adds.
 */
export const VIEWER_INPUTS: ViewerInputDeclaration = deepFreeze({
  version: VIEWER_INPUTS_VERSION,
  inputs: [
    // The camera, per view. Its position is CPU only: uniform-rate work runs
    // on the CPU in float64 (`ir/rates.ts`), and Earth-fixed meters don't
    // survive float32. A GPU form in render space would be a new entry.
    {
      name: "camera.position",
      type: "float3",
      unit: "meters",
      reference:
        "the world's body-fixed reference frame (Earth-fixed for Earth)",
      rate: "uniform",
      cadence: "cameraMove",
      where: "cpu",
      since: V01,
      description: "Where the view's camera is (`Camera.position`).",
    },
    {
      name: "camera.direction",
      type: "float3",
      unit: "none",
      reference:
        "the world's body-fixed reference frame (Earth-fixed for Earth)",
      rate: "uniform",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description: "The unit vector the camera looks along.",
    },
    {
      name: "camera.up",
      type: "float3",
      unit: "none",
      reference:
        "the world's body-fixed reference frame (Earth-fixed for Earth)",
      rate: "uniform",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description: "The camera's up unit vector.",
    },
    {
      name: "camera.fieldOfView",
      type: "float",
      unit: "radians",
      rate: "uniform",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description:
        "The field of view across the viewport's larger dimension (`Camera.fov`).",
    },
    {
      name: "camera.near",
      type: "float",
      unit: "meters",
      rate: "uniform",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description: "The near plane's distance from the camera.",
    },
    {
      name: "camera.viewportSize",
      type: "float2",
      unit: "pixels",
      rate: "uniform",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description: "The view's width and height.",
    },
    // View scale, at the point being styled.
    {
      name: "view.metersPerPixel",
      type: "float",
      unit: "metersPerPixel",
      rate: "vertex",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description:
        "The ground distance one pixel spans at the point, in meters: what turns screen pixels into ground meters.",
    },
    {
      name: "view.scaleDenominator",
      type: "float",
      unit: "ratio",
      rate: "vertex",
      cadence: "cameraMove",
      where: "both",
      since: V01,
      description:
        "The map scale at the point, as its denominator: meters per pixel over the standard 0.28 mm pixel (`STANDARD_PIXEL_METERS`), for paper units.",
    },
    // Time: uniform, so evaluated on the CPU in float64 (`ir/rates.ts`).
    {
      name: "time.seconds",
      type: "float",
      unit: "seconds",
      reference:
        "UTC, seconds since 1970-01-01T00:00:00Z without leap seconds (the scene clock's `seconds`)",
      rate: "uniform",
      cadence: "tick",
      where: "cpu",
      since: V01,
      description: "The time the view shows.",
    },
    // Terrain: sampled by jobs on the CPU (`TerrainSource.sampleJob`), or
    // read from a texture on the GPU, which nothing supplies yet
    // (`NOT_YET_SUPPLIED`). Heights are above the terrain source's body's
    // ellipsoid; a terrain source today is the Earth's (WGS84).
    {
      name: "terrain.height",
      type: "float",
      unit: "meters",
      reference: "height above the body's ellipsoid (WGS84 for the Earth)",
      rate: "vertex",
      cadence: "load",
      where: "both",
      since: V01,
      description:
        "The terrain's height under the point, from the finest loaded tile there (as `TerrainSource.sampleHeight`).",
    },
    {
      name: "terrain.gradient",
      type: "float2",
      unit: "metersPerMeter",
      reference:
        "east and north along the body's ellipsoid (WGS84 for the Earth); height above it",
      rate: "vertex",
      cadence: "load",
      where: "both",
      since: V01,
      description:
        "The terrain's slope under the point: the rise of `terrain.height` per meter east and per meter north, constant over each of the tile's triangles.",
    },
  ],
  families: [
    {
      prefix: "state.",
      rate: "feature",
      cadence: "write",
      where: "both",
      since: V01,
      description:
        "Per-feature state columns, keyed by stable ID (CS-1108, CS-338): `state.<column>`, typed by the column's declaration.",
    },
  ],
});

/** An input's name: dotted, each part lower camel case. */
const NAME = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/;
const VERSION = /^cesium-viewer-inputs\/(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const TYPES: readonly Type[] = [
  "bool",
  "int",
  "float",
  "float2",
  "float3",
  "float4",
];
const SIDES: readonly InputSide[] = ["cpu", "gpu", "both"];
const UNITS: readonly InputUnit[] = [
  "none",
  "ratio",
  "meters",
  "radians",
  "seconds",
  "pixels",
  "metersPerPixel",
  "metersPerMeter",
];
const CADENCES: readonly Cadence[] = ["load", "cameraMove", "tick", "write"];

/**
 * Inputs this build declares but nothing supplies yet, as `name:side`:
 * every content refuses them, whatever its own `supplies` says. Terrain on
 * the GPU waits for a texture.
 */
export const NOT_YET_SUPPLIED: ReadonlySet<string> = new Set([
  "terrain.height:gpu",
  "terrain.gradient:gpu",
]);
const SIDE_NAME: Record<InputSide, string> = {
  cpu: "CPU",
  gpu: "GPU",
  both: "CPU and the GPU",
};

/** A refusal: it names the input (or the field) it is about. */
export class ViewerInputError extends Error {
  constructor(
    message: string,
    /** The input it refuses, when it is about one. */
    readonly input?: string,
  ) {
    super(input === undefined ? message : `input '${input}': ${message}`);
    this.name = "ViewerInputError";
  }
}

/** `[major, minor]` of a version, or undefined when it isn't one. */
export function parseViewerInputsVersion(
  version: string,
): [number, number] | undefined {
  const m = VERSION.exec(version);
  return m ? [Number(m[1]), Number(m[2])] : undefined;
}

function versionOf(version: string, what: string): [number, number] {
  const v = parseViewerInputsVersion(version);
  if (!v) {
    throw new ViewerInputError(
      `${what} '${version}' isn't 'cesium-viewer-inputs/<major>.<minor>'`,
    );
  }
  return v;
}

const newer = (a: [number, number], b: [number, number]) =>
  a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

/** An entry's rate, cadence and side are of their lists. */
function checkWhen(
  entry: Pick<ViewerInput, "rate" | "cadence" | "where">,
  name: string,
): void {
  if (!RATES.includes(entry.rate)) {
    throw new ViewerInputError(
      `rate '${String(entry.rate)}' isn't an IR rate`,
      name,
    );
  }
  if (!CADENCES.includes(entry.cadence)) {
    throw new ViewerInputError(
      `cadence '${String(entry.cadence)}' isn't one of ${CADENCES.join(", ")}`,
      name,
    );
  }
  if (!SIDES.includes(entry.where)) {
    throw new ViewerInputError(
      `side '${String(entry.where)}' isn't cpu, gpu or both`,
      name,
    );
  }
}

/**
 * Checks a declaration is well formed: names are unique and dotted, each
 * entry's `since` is a version of the same major no newer than the
 * declaration's, no name falls inside a family, and every type, unit,
 * rate, cadence and side is one of its list. Throws a
 * `ViewerInputError` naming what is wrong.
 */
export function checkViewerInputDeclaration(
  declaration: ViewerInputDeclaration,
): void {
  const own = versionOf(declaration.version, "version");
  const since = (s: string, name: string) => {
    const v = versionOf(s, `'since' of '${name}'`);
    if (v[0] !== own[0] || newer(v, own)) {
      throw new ViewerInputError(
        `added in '${s}', which isn't a version up to '${declaration.version}'`,
        name,
      );
    }
  };
  const seen = new Set<string>();
  for (const family of declaration.families) {
    if (!/^[a-z][A-Za-z0-9]*\.$/.test(family.prefix)) {
      throw new ViewerInputError(
        `family prefix '${family.prefix}' isn't one lower camel case word and a dot`,
      );
    }
    if (seen.has(family.prefix)) {
      throw new ViewerInputError(
        `family prefix '${family.prefix}' is declared twice`,
      );
    }
    checkWhen(family, family.prefix);
    seen.add(family.prefix);
    since(family.since, family.prefix);
  }
  for (const input of declaration.inputs) {
    if (!NAME.test(input.name)) {
      throw new ViewerInputError(
        "a name is dotted, each part lower camel case",
        input.name,
      );
    }
    if (seen.has(input.name)) {
      throw new ViewerInputError("declared twice", input.name);
    }
    const family = declaration.families.find((f) =>
      input.name.startsWith(f.prefix),
    );
    if (family) {
      throw new ViewerInputError(
        `inside the family '${family.prefix}', whose members the content declares`,
        input.name,
      );
    }
    if (!TYPES.includes(input.type)) {
      throw new ViewerInputError(
        `type '${String(input.type)}' isn't an IR type`,
        input.name,
      );
    }
    if (!UNITS.includes(input.unit)) {
      throw new ViewerInputError(
        `unit '${String(input.unit)}' isn't one of ${UNITS.join(", ")}`,
        input.name,
      );
    }
    checkWhen(input, input.name);
    seen.add(input.name);
    since(input.since, input.name);
  }
}

/** One input a style reads, as its plan asks for it. */
export interface InputRequestEntry {
  readonly name: string;
  readonly type: Type;
  readonly unit: InputUnit;
  /** The side the plan reads it on; default either. */
  readonly side?: "cpu" | "gpu";
}

/** The inputs a style's plan reads, in a version of the declaration. */
export interface InputRequest {
  /** `cesium-viewer-inputs/<major>.<minor>`: the lowest that has them all. */
  readonly format: string;
  readonly inputs: readonly InputRequestEntry[];
}

/** A state column's declaration, as the content declares it (CS-338). */
export interface ColumnDeclaration {
  readonly type: Type;
  readonly unit: InputUnit;
}

/** What one content supplies, for `resolveViewerInputs`. */
export interface InputSupply {
  /**
   * What the content is, for refusals: its kind ("a tileset", "a vector
   * source"). Never its declared name: the engine's messages don't print
   * one (CS-1101).
   */
  readonly content?: string;
  /**
   * Whether this content has the input on that side: terrain inputs only
   * where the world has terrain, say. Default: everything declared. An
   * input in `NOT_YET_SUPPLIED` is refused either way.
   */
  supplies?(name: string, side: "cpu" | "gpu"): boolean;
  /** Its state columns, by input name (`state.selected`). Default none. */
  readonly columns?: ReadonlyMap<string, ColumnDeclaration>;
}

/** A requested input as the viewer supplies it. */
export interface ResolvedInput {
  readonly name: string;
  readonly type: Type;
  readonly unit: InputUnit;
  readonly reference?: string;
  readonly rate: Rate;
  readonly cadence: Cadence;
  readonly where: InputSide;
}

const REQUEST_FIELDS = ["format", "inputs"];
const ENTRY_FIELDS = ["name", "type", "unit", "side"];

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * Resolves the inputs a style's plan reads against a viewer's declaration
 * and what one content supplies. `request` is untrusted (a document from
 * the runtime). Throws a `ViewerInputError` naming the input, never
 * guessing:
 *
 * - another major version, or in 0.x any other version, naming both;
 * - in a request of this declaration's minor or older, an unknown field
 *   (a newer minor's optional fields are ignored), or an input added after
 *   the request's version;
 * - an input the declaration doesn't have, or one this content doesn't
 *   supply on the side the plan reads it;
 * - a type or a unit other than the input's (CS-1139).
 */
export function resolveViewerInputs(
  request: unknown,
  declaration: ViewerInputDeclaration = VIEWER_INPUTS,
  supply: InputSupply = {},
): ResolvedInput[] {
  if (!isObject(request)) {
    throw new ViewerInputError("a request is an object");
  }
  const format = request.format;
  if (typeof format !== "string") {
    throw new ViewerInputError("the request has no 'format' text");
  }
  const asked = versionOf(format, "format");
  const own = versionOf(declaration.version, "version");
  if (own[0] === 0 && format !== declaration.version) {
    throw new ViewerInputError(
      `unknown version '${format}'; this viewer reads '${declaration.version}' only (0.x is experimental: any 0.x release may change the inputs)`,
    );
  }
  if (asked[0] !== own[0]) {
    throw new ViewerInputError(
      `unknown major version ${asked[0]} (format '${format}'); this viewer reads major version ${own[0]}`,
    );
  }
  // A newer minor may add optional fields; this minor or older may not.
  const strict = !newer(asked, own);
  const unknownField = (
    obj: Record<string, unknown>,
    allowed: readonly string[],
    what: string,
    input?: string,
  ) => {
    const extra = Object.keys(obj).find((k) => !allowed.includes(k));
    if (strict && extra !== undefined) {
      throw new ViewerInputError(`unknown field '${extra}' on ${what}`, input);
    }
  };
  unknownField(request, REQUEST_FIELDS, "the request");
  if (!Array.isArray(request.inputs)) {
    throw new ViewerInputError("'inputs' is a list");
  }
  const forContent = supply.content ? ` for ${supply.content}` : "";
  const seen = new Set<string>();
  const resolved: ResolvedInput[] = [];
  for (const entry of request.inputs as unknown[]) {
    if (!isObject(entry) || typeof entry.name !== "string") {
      throw new ViewerInputError("each input is an object with a 'name'");
    }
    const name = entry.name;
    unknownField(entry, ENTRY_FIELDS, "an input", name);
    if (!NAME.test(name)) {
      throw new ViewerInputError(
        "a name is dotted, each part lower camel case",
        name,
      );
    }
    if (seen.has(name)) {
      throw new ViewerInputError("requested twice", name);
    }
    seen.add(name);
    if (
      entry.side !== undefined &&
      entry.side !== "cpu" &&
      entry.side !== "gpu"
    ) {
      throw new ViewerInputError(
        `side '${String(entry.side)}' isn't cpu or gpu`,
        name,
      );
    }
    const side = entry.side as "cpu" | "gpu" | undefined;
    let found: ResolvedInput;
    const input = declaration.inputs.find((i) => i.name === name);
    const family = input
      ? undefined
      : declaration.families.find((f) => name.startsWith(f.prefix));
    if (input) {
      if (strict && newer(versionOf(input.since, "since"), asked)) {
        throw new ViewerInputError(
          `added in '${input.since}', after the request's '${format}'`,
          name,
        );
      }
      found = input;
    } else if (family) {
      if (strict && newer(versionOf(family.since, "since"), asked)) {
        throw new ViewerInputError(
          `its family '${family.prefix}' was added in '${family.since}', after the request's '${format}'`,
          name,
        );
      }
      const column = supply.columns?.get(name);
      if (!column) {
        throw new ViewerInputError(
          `no such ${family.prefix.slice(0, -1)} column${forContent}`,
          name,
        );
      }
      found = {
        name,
        type: column.type,
        unit: column.unit,
        rate: family.rate,
        cadence: family.cadence,
        where: family.where,
      };
    } else {
      throw new ViewerInputError(
        `not an input of this viewer ('${declaration.version}')`,
        name,
      );
    }
    if (entry.type !== found.type) {
      throw new ViewerInputError(
        `it is ${found.type}; the request reads it as ${String(entry.type)}`,
        name,
      );
    }
    if (entry.unit !== found.unit) {
      throw new ViewerInputError(
        `it is in ${found.unit}; the request reads it in ${String(entry.unit)}`,
        name,
      );
    }
    const declaredOn = (s: "cpu" | "gpu") =>
      found.where === "both" || found.where === s;
    if (side && !declaredOn(side)) {
      throw new ViewerInputError(
        `this viewer supplies it on the ${SIDE_NAME[found.where]} only`,
        name,
      );
    }
    // The sides the plan could read it on: the one it asks for, or any.
    const sides = side ? [side] : (["cpu", "gpu"] as const).filter(declaredOn);
    const supplied = (s: "cpu" | "gpu") =>
      !NOT_YET_SUPPLIED.has(`${name}:${s}`) &&
      (supply.supplies?.(name, s) ?? true);
    if (!sides.some(supplied)) {
      throw new ViewerInputError(
        `not supplied${side ? ` on the ${SIDE_NAME[side]}` : ""}${forContent}`,
        name,
      );
    }
    resolved.push(found);
  }
  return resolved;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) {
      deepFreeze(v);
    }
    Object.freeze(value);
  }
  return value;
}
