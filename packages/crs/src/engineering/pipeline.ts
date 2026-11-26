// Structured PROJ pipelines. A pipeline is data (steps with parameters); the
// only place a pipeline string is made is `formatPipeline`, which validates
// every key and value. `parsePipeline` reads a PROJ string into the same data.

/** A parameter's value: its text, or `true` for a bare flag such as `+inv`. */
export type ParamValue = string | true;

/** One PROJ operation; `operation` is the `+proj=` value. */
export interface PipelineStep {
  readonly operation: string;
  /** Run in reverse (`+inv`). */
  readonly inverse?: boolean;
  /** Parameters other than `proj` and `inv`, in written order. */
  readonly params?: Readonly<Record<string, ParamValue>>;
}

export interface Pipeline {
  /** Parameters written before the first step (`+proj=pipeline +ellps=GRS80 ...`). */
  readonly globals?: Readonly<Record<string, ParamValue>>;
  readonly steps: readonly PipelineStep[];
}

/**
 * The parameters that name grid files, and so need them loaded: `grids`,
 * `nadgrids` and `geoidgrids`, a `tinshift`'s `file`, a `defmodel`'s `model`
 * (the catalog's `.json` entries), and a `deformation`'s or an
 * `xyzgridshift`'s `xy_grids` and `z_grids`. These are every file-valued
 * parameter PROJ 9.7's operations read (the `s`/`t` parameter names in
 * proj_capi.wasm, 2026-11-07), besides `init`, which reads an init file.
 */
export type GridKey =
  | "grids"
  | "nadgrids"
  | "geoidgrids"
  | "file"
  | "model"
  | "xy_grids"
  | "z_grids";

export interface PipelineGrid {
  readonly name: string;
  /** Written `@name`: PROJ goes on without it. */
  readonly optional: boolean;
  readonly key: GridKey;
}

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const GRID_KEYS: readonly GridKey[] = [
  "grids",
  "nadgrids",
  "geoidgrids",
  "file",
  "model",
  "xy_grids",
  "z_grids",
];

function shown(text: string): string {
  return JSON.stringify(text.length > 60 ? `${text.slice(0, 57)}...` : text);
}

function checkKey(key: string): void {
  if (!KEY.test(key)) {
    throw new Error(
      `PROJ pipeline: ${shown(key)} is not a valid parameter name`,
    );
  }
}

// What PROJ writes in a value (checked against every string proj.db 9.7.1
// produces). An allowlist, not a blocklist: PROJ's tokenizer honors double
// quotes, so a quote could hide a "+step" and make PROJ run another pipeline
// than the one validated here.
const VALUE = /^[A-Za-z0-9_.,@/:=-]+$/;

function checkValue(key: string, value: unknown): asserts value is string {
  if (typeof value !== "string" || !VALUE.test(value)) {
    throw new Error(
      `PROJ pipeline: the value ${shown(String(value))} of +${key} is empty or holds a character outside A-Z a-z 0-9 _ . , @ / : = -`,
    );
  }
}

function tokens(
  text: string,
  what: string,
): { key: string; value: ParamValue }[] {
  const out: { key: string; value: ParamValue }[] = [];
  for (const token of text.trim().split(/\s+/)) {
    if (token === "") {
      continue;
    }
    if (!token.startsWith("+")) {
      throw new Error(
        `PROJ pipeline: ${what} has the token ${shown(token)}, which does not start with "+"`,
      );
    }
    const equals = token.indexOf("=");
    const key = equals < 0 ? token.slice(1) : token.slice(1, equals);
    checkKey(key);
    if (equals < 0) {
      out.push({ key, value: true });
    } else {
      const value = token.slice(equals + 1);
      checkValue(key, value);
      out.push({ key, value });
    }
  }
  return out;
}

function collect(
  list: { key: string; value: ParamValue }[],
  what: string,
): Record<string, ParamValue> {
  const params: Record<string, ParamValue> = {};
  for (const { key, value } of list) {
    if (Object.hasOwn(params, key)) {
      throw new Error(`PROJ pipeline: ${what} repeats +${key}`);
    }
    params[key] = value;
  }
  return params;
}

function parseStep(text: string, index: number): PipelineStep {
  const what = `step ${index + 1}`;
  const list = tokens(text, what);
  if (list.length === 0) {
    throw new Error(`PROJ pipeline: ${what} is empty`);
  }
  let inverse = false;
  let operation: string | undefined;
  const rest: { key: string; value: ParamValue }[] = [];
  for (const entry of list) {
    if (entry.key === "inv" && entry.value === true) {
      inverse = true;
    } else if (entry.key === "inv" || entry.key === "step") {
      throw new Error(`PROJ pipeline: ${what} has +${entry.key} with a value`);
    } else if (entry.key === "proj") {
      if (typeof entry.value !== "string" || operation !== undefined) {
        throw new Error(`PROJ pipeline: ${what} has a bad +proj`);
      }
      operation = entry.value;
    } else {
      rest.push(entry);
    }
  }
  if (operation === undefined) {
    throw new Error(`PROJ pipeline: ${what} has no +proj`);
  }
  checkKey(operation);
  if (operation === "pipeline") {
    throw new Error(`PROJ pipeline: ${what} nests a pipeline`);
  }
  const params = collect(rest, what);
  return {
    operation,
    ...(inverse && { inverse }),
    ...(rest.length > 0 && { params }),
  };
}

/**
 * Reads a PROJ string (`+key[=value]` tokens) into a `Pipeline`. A string
 * that is not a `+proj=pipeline` is a single step. Throws on an empty step, a
 * token that does not start with "+", a step with no `+proj`, or a repeated
 * parameter.
 */
export function parsePipeline(text: string): Pipeline {
  const parts = text.split(/\s\+step(?=\s|$)|^\+step(?=\s|$)/);
  const head = tokens(parts[0]!, "the pipeline");
  const wrapper = head.find((entry) => entry.key === "proj");
  const isPipeline = wrapper !== undefined && wrapper.value === "pipeline";
  if (!isPipeline) {
    if (parts.length > 1) {
      throw new Error(
        `PROJ pipeline: "+step" needs "+proj=pipeline" before it`,
      );
    }
    return { steps: [parseStep(text, 0)] };
  }
  const globals = head.filter((entry) => entry !== wrapper);
  const steps = parts.slice(1).map(parseStep);
  if (steps.length === 0) {
    throw new Error("PROJ pipeline: the pipeline has no steps");
  }
  return {
    ...(globals.length > 0 && { globals: collect(globals, "the pipeline") }),
    steps,
  };
}

function writeParams(
  params: Readonly<Record<string, ParamValue>> | undefined,
  reserved: readonly string[],
): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    checkKey(key);
    if (reserved.includes(key)) {
      throw new Error(
        `PROJ pipeline: +${key} is not allowed as a parameter here`,
      );
    }
    if (value === true) {
      out.push(`+${key}`);
    } else {
      checkValue(key, value as unknown);
      out.push(`+${key}=${value}`);
    }
  }
  return out;
}

function writeStep(step: PipelineStep): string {
  checkKey(step.operation);
  return [
    ...(step.inverse ? ["+inv"] : []),
    `+proj=${step.operation}`,
    ...writeParams(step.params, ["proj", "inv", "step"]),
  ].join(" ");
}

/**
 * The PROJ string for a pipeline: the only place one is made. It validates
 * every key (letters, digits and "_", not starting with a digit) and value
 * (only A-Z a-z 0-9 _ . , @ / : = -, so no quote, space or "+") and throws,
 * naming the token. One step with no globals is written without the
 * `+proj=pipeline` wrapper, so a one-step pipeline PROJ wrote with the wrapper
 * is equivalent, not identical, after a round trip.
 */
export function formatPipeline(pipeline: Pipeline): string {
  const { globals, steps } = pipeline;
  const globalTokens = writeParams(globals, ["proj", "step"]);
  if (steps.length === 0) {
    throw new Error("PROJ pipeline: the pipeline has no steps");
  }
  if (steps.length === 1 && globalTokens.length === 0) {
    return writeStep(steps[0]!);
  }
  return [
    "+proj=pipeline",
    ...globalTokens,
    ...steps.map((step) => `+step ${writeStep(step)}`),
  ].join(" ");
}

/**
 * The grid files a pipeline names (`grids`, `nadgrids`, `geoidgrids`, `file`,
 * `model`, and `deformation`/`xyzgridshift`'s `xy_grids` and `z_grids`: every
 * key of `GRID_KEYS`, in steps and globals), in written order. Each value splits on
 * ","; a leading "@" marks the grid optional; PROJ's special name `null` is
 * dropped.
 */
export function pipelineGrids(pipeline: Pipeline): readonly PipelineGrid[] {
  const out: PipelineGrid[] = [];
  const scan = (params: Readonly<Record<string, ParamValue>> | undefined) => {
    for (const key of GRID_KEYS) {
      const value = params?.[key];
      if (typeof value !== "string") {
        continue;
      }
      for (const raw of value.split(",")) {
        const optional = raw.startsWith("@");
        const name = optional ? raw.slice(1) : raw;
        if (name !== "" && name !== "null") {
          out.push({ name, optional, key });
        }
      }
    }
  };
  scan(pipeline.globals);
  for (const step of pipeline.steps) {
    scan(step.params);
  }
  return out;
}

/** A grid a pipeline's height step reads, with that step's direction and multiplier. */
interface VerticalShift {
  readonly name: string;
  /** The step runs in reverse (`+inv`). */
  readonly inverse: boolean;
  /** Its `+multiplier`, as written; "1" when absent. */
  readonly multiplier: string;
}

function verticalShifts(pipeline: Pipeline): VerticalShift[] {
  const out: VerticalShift[] = [];
  const scan = (
    params: Readonly<Record<string, ParamValue>> | undefined,
    vgridshift: boolean,
    inverse: boolean,
  ) => {
    const multiplier = params?.multiplier;
    for (const grid of pipelineGrids({ globals: params, steps: [] })) {
      if (grid.key === "geoidgrids" || (vgridshift && grid.key === "grids")) {
        out.push({
          name: grid.name,
          inverse,
          multiplier: typeof multiplier === "string" ? multiplier : "1",
        });
      }
    }
  };
  scan(pipeline.globals, false, false);
  for (const step of pipeline.steps) {
    scan(step.params, step.operation === "vgridshift", step.inverse === true);
  }
  return out;
}

/**
 * The grids a pipeline's height step reads: a `vgridshift` step's `grids`
 * (how PROJ writes a geoid model, or a vertical-to-vertical offset) and any
 * `geoidgrids`, each name once, in written order. A horizontal or 3D grid
 * shift (`hgridshift`, `gridshift`) isn't one, though a NADCON5 grid also
 * moves the ellipsoidal height.
 */
export function pipelineVerticalGrids(pipeline: Pipeline): readonly string[] {
  return [...new Set(verticalShifts(pipeline).map((shift) => shift.name))];
}

/**
 * `pipelineVerticalGrids` with how each is applied, as comparable keys
 * ("us_noaa_g2018u0.tif x1", "inv us_noaa_g2018u0.tif x1"): the grid's
 * name, its step's `+inv` and its `+multiplier` ("1" when absent), each key
 * once, in written order. Two pipelines with the same keys shift heights by
 * the same grids the same way.
 */
export function pipelineVerticalShifts(pipeline: Pipeline): readonly string[] {
  return [
    ...new Set(
      verticalShifts(pipeline).map(
        (shift) =>
          `${shift.inverse ? "inv " : ""}${shift.name} x${shift.multiplier}`,
      ),
    ),
  ];
}

/** The Helmert parameters that are rates (per year): a step with one that isn't zero moves with time. `dtheta` is the 2D Helmert's rotation rate. */
const HELMERT_RATES: readonly string[] = [
  "dx",
  "dy",
  "dz",
  "drx",
  "dry",
  "drz",
  "ds",
  "dtheta",
];

/** How a pipeline depends on the coordinate time. */
export interface TimeDependence {
  /** A step with rates (a dynamic datum's Helmert, a velocity grid shift): with no coordinate time, PROJ leaves the rates out. */
  readonly rates: boolean;
  /** A `deformation` or `defmodel` step: PROJ refuses a point with no coordinate time. */
  readonly model: boolean;
}

/**
 * How the pipeline's answer depends on the coordinate time: `rates` for a
 * Helmert step (`helmert`, with a rate that isn't zero) or a grid shift
 * (`hgridshift`, `vgridshift`) that names `+t_epoch` or `+t_final`; `model`
 * for a `deformation` or `defmodel` step.
 */
export function pipelineTimeDependence(pipeline: Pipeline): TimeDependence {
  let rates = false;
  let model = false;
  for (const step of pipeline.steps) {
    if (step.operation === "deformation" || step.operation === "defmodel") {
      model = true;
    } else if (step.operation === "helmert") {
      rates ||= HELMERT_RATES.some((key) => {
        const value = step.params?.[key];
        return typeof value === "string" && Number(value) !== 0;
      });
    } else if (
      step.operation === "hgridshift" ||
      step.operation === "vgridshift"
    ) {
      rates ||=
        step.params?.["t_epoch"] !== undefined ||
        step.params?.["t_final"] !== undefined;
    }
  }
  return { rates, model };
}

/**
 * Whether the pipeline's answer depends on the coordinate time
 * (`pipelineTimeDependence`). Run with no coordinate epoch, the answer is for
 * no stated time.
 */
export function pipelineTimeDependent(pipeline: Pipeline): boolean {
  const { rates, model } = pipelineTimeDependence(pipeline);
  return rates || model;
}
