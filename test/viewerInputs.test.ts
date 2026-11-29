// The viewer-input interface the styling runtime reads (CS-1206,
// docs/design/styling-runtime.md, sections 4.3 and 8): the declaration, its
// first entries, its version, and refusal by name.
import { describe, expect, it } from "vitest";
import {
  VIEWER_INPUTS,
  VIEWER_INPUTS_VERSION,
  ViewerInputError,
  NOT_YET_SUPPLIED,
  checkViewerInputDeclaration,
  parseViewerInputsVersion,
  resolveViewerInputs,
  type ViewerInputDeclaration,
} from "../packages/core/src/styling/viewerInputs.ts";

/**
 * Version 0.1's entries as released: a released entry never changes, so
 * this list only grows. Editing a line here is changing a meaning, which
 * takes a new major version.
 */
const BODY_FIXED =
  "the world's body-fixed reference frame (Earth-fixed for Earth)";
const RELEASED_0_1 = [
  `camera.position float3 meters uniform cameraMove cpu | ${BODY_FIXED}`,
  `camera.direction float3 none uniform cameraMove both | ${BODY_FIXED}`,
  `camera.up float3 none uniform cameraMove both | ${BODY_FIXED}`,
  "camera.fieldOfView float radians uniform cameraMove both | -",
  "camera.near float meters uniform cameraMove both | -",
  "camera.viewportSize float2 pixels uniform cameraMove both | -",
  "view.metersPerPixel float metersPerPixel vertex cameraMove both | -",
  "view.scaleDenominator float ratio vertex cameraMove both | -",
  "time.seconds float seconds uniform tick cpu | UTC, seconds since 1970-01-01T00:00:00Z without leap seconds (the scene clock's `seconds`)",
  "terrain.height float meters vertex load both | height above the body's ellipsoid (WGS84 for the Earth)",
  "terrain.gradient float2 metersPerMeter vertex load both | east and north along the body's ellipsoid (WGS84 for the Earth); height above it",
];

const request = (
  inputs: Record<string, unknown>[],
  format = VIEWER_INPUTS_VERSION,
) => ({ format, inputs });

const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ViewerInputError);
    return (error as Error).message;
  }
  throw new Error("expected a refusal");
};

describe("the declaration", () => {
  it("is well formed", () => {
    expect(() => checkViewerInputDeclaration(VIEWER_INPUTS)).not.toThrow();
    expect(VIEWER_INPUTS.version).toBe("cesium-viewer-inputs/0.1");
  });

  it("keeps 0.1's entries as released", () => {
    const released = VIEWER_INPUTS.inputs
      .filter((i) => i.since === "cesium-viewer-inputs/0.1")
      .map((i) =>
        [
          i.name,
          i.type,
          i.unit,
          i.rate,
          i.cadence,
          i.where,
          "|",
          i.reference ?? "-",
        ].join(" "),
      );
    expect(released).toEqual(RELEASED_0_1);
    expect(
      VIEWER_INPUTS.families.map((f) =>
        [f.prefix, f.rate, f.cadence, f.where, f.since].join(" "),
      ),
    ).toEqual(["state. feature write both cesium-viewer-inputs/0.1"]);
  });

  it("declares the camera, terrain heights and gradients, time, view scale and the state columns", () => {
    const names = VIEWER_INPUTS.inputs.map((i) => i.name);
    for (const name of [
      "camera.position",
      "terrain.height",
      "terrain.gradient",
      "time.seconds",
      "view.metersPerPixel",
    ]) {
      expect(names).toContain(name);
    }
    expect(VIEWER_INPUTS.families.map((f) => f.prefix)).toEqual(["state."]);
  });

  it("names the datum, reference frame or time scale of what has one", () => {
    const reference = (name: string) =>
      VIEWER_INPUTS.inputs.find((i) => i.name === name)!.reference;
    expect(reference("terrain.height")).toMatch(
      /body's ellipsoid \(WGS84 for the Earth\)/,
    );
    expect(reference("camera.position")).toMatch(/reference frame/);
    expect(reference("time.seconds")).toMatch(/UTC/);
  });

  it("can't be changed in place", () => {
    expect(Object.isFrozen(VIEWER_INPUTS.inputs[0])).toBe(true);
    expect(Object.isFrozen(VIEWER_INPUTS.inputs)).toBe(true);
  });

  it("refuses a malformed declaration, naming what is wrong", () => {
    const with_ = (
      changes: Partial<ViewerInputDeclaration>,
    ): ViewerInputDeclaration => ({ ...VIEWER_INPUTS, ...changes });
    const first = VIEWER_INPUTS.inputs[0]!;
    expect(
      refusal(() =>
        checkViewerInputDeclaration(with_({ inputs: [first, { ...first }] })),
      ),
    ).toBe("input 'camera.position': declared twice");
    for (const [field, value, message] of [
      ["unit", "feet", "unit 'feet' isn't one of none, ratio"],
      ["rate", "item", "rate 'item' isn't an IR rate"],
      ["cadence", "hourly", "cadence 'hourly' isn't one of load"],
      ["where", "disk", "side 'disk' isn't cpu, gpu or both"],
    ] as const) {
      expect(
        refusal(() =>
          checkViewerInputDeclaration(
            with_({ inputs: [{ ...first, [field]: value } as never] }),
          ),
        ),
      ).toContain(`input 'camera.position': ${message}`);
    }
    expect(
      refusal(() =>
        checkViewerInputDeclaration(
          with_({
            families: [
              { ...VIEWER_INPUTS.families[0]!, cadence: "never" as never },
            ],
          }),
        ),
      ),
    ).toBe(
      "input 'state.': cadence 'never' isn't one of load, cameraMove, tick, write",
    );
    expect(
      refusal(() =>
        checkViewerInputDeclaration(
          with_({ inputs: [{ ...first, name: "Camera.position" }] }),
        ),
      ),
    ).toMatch(/'Camera.position': a name is dotted/);
    expect(
      refusal(() =>
        checkViewerInputDeclaration(
          with_({ inputs: [{ ...first, name: "state.selected" }] }),
        ),
      ),
    ).toMatch(/'state.selected': inside the family 'state.'/);
    expect(
      refusal(() =>
        checkViewerInputDeclaration(
          with_({
            inputs: [{ ...first, since: "cesium-viewer-inputs/0.2" }],
          }),
        ),
      ),
    ).toMatch(/added in 'cesium-viewer-inputs\/0.2'/);
    expect(
      refusal(() => checkViewerInputDeclaration(with_({ version: "0.1" }))),
    ).toMatch(/isn't 'cesium-viewer-inputs\/<major>.<minor>'/);
  });

  it("parses a version", () => {
    expect(parseViewerInputsVersion("cesium-viewer-inputs/1.12")).toEqual([
      1, 12,
    ]);
    expect(parseViewerInputsVersion("cesium-viewer-inputs/01.0")).toBe(
      undefined,
    );
  });
});

describe("resolving a style's inputs", () => {
  it("answers each input as the viewer supplies it", () => {
    const resolved = resolveViewerInputs(
      request([
        { name: "terrain.height", type: "float", unit: "meters", side: "cpu" },
        { name: "view.metersPerPixel", type: "float", unit: "metersPerPixel" },
      ]),
    );
    expect(resolved.map((r) => [r.name, r.rate, r.cadence])).toEqual([
      ["terrain.height", "vertex", "load"],
      ["view.metersPerPixel", "vertex", "cameraMove"],
    ]);
  });

  it("types a state column by the content's declaration", () => {
    const columns = new Map([
      ["state.selected", { type: "bool" as const, unit: "none" as const }],
    ]);
    const [selected] = resolveViewerInputs(
      request([{ name: "state.selected", type: "bool", unit: "none" }]),
      VIEWER_INPUTS,
      { columns },
    );
    expect(selected).toEqual({
      name: "state.selected",
      type: "bool",
      unit: "none",
      rate: "feature",
      cadence: "write",
      where: "both",
    });
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([{ name: "state.hidden", type: "bool", unit: "none" }]),
          VIEWER_INPUTS,
          { columns, content: "a tileset" },
        ),
      ),
    ).toBe("input 'state.hidden': no such state column for a tileset");
  });

  it("refuses an input the viewer doesn't declare, by name", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([{ name: "weather.wind", type: "float2", unit: "meters" }]),
        ),
      ),
    ).toBe(
      "input 'weather.wind': not an input of this viewer ('cesium-viewer-inputs/0.1')",
    );
  });

  it("refuses another type or another unit, by name (CS-1139)", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([{ name: "terrain.height", type: "float2", unit: "meters" }]),
        ),
      ),
    ).toBe(
      "input 'terrain.height': it is float; the request reads it as float2",
    );
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([{ name: "terrain.height", type: "float", unit: "pixels" }]),
        ),
      ),
    ).toBe(
      "input 'terrain.height': it is in meters; the request reads it in pixels",
    );
  });

  it("refuses an input on a side the viewer doesn't supply it on", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([
            {
              name: "camera.position",
              type: "float3",
              unit: "meters",
              side: "gpu",
            },
          ]),
        ),
      ),
    ).toBe("input 'camera.position': this viewer supplies it on the CPU only");
  });

  it("refuses an input this content doesn't supply, naming the input and the content's kind", () => {
    const noTerrain = {
      content: "a vector source",
      supplies: (name: string) => !name.startsWith("terrain."),
    };
    const terrain = [
      { name: "terrain.gradient", type: "float2", unit: "metersPerMeter" },
    ];
    expect(
      refusal(() =>
        resolveViewerInputs(request(terrain), VIEWER_INPUTS, noTerrain),
      ),
    ).toBe("input 'terrain.gradient': not supplied for a vector source");
    // Supplied on the CPU only (no terrain texture yet): a CPU read
    // resolves, a GPU read is refused.
    const cpuOnly = {
      supplies: (_name: string, side: "cpu" | "gpu") => side === "cpu",
    };
    expect(
      resolveViewerInputs(
        request([{ ...terrain[0]!, side: "cpu" }]),
        VIEWER_INPUTS,
        cpuOnly,
      ),
    ).toHaveLength(1);
    expect(
      resolveViewerInputs(request(terrain), VIEWER_INPUTS, cpuOnly),
    ).toHaveLength(1);
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([{ ...terrain[0]!, side: "gpu" }]),
          VIEWER_INPUTS,
          cpuOnly,
        ),
      ),
    ).toBe("input 'terrain.gradient': not supplied on the GPU");
  });

  it("refuses terrain on the GPU for every content while nothing supplies its texture", () => {
    const gpu = {
      name: "terrain.height",
      type: "float",
      unit: "meters",
      side: "gpu",
    };
    expect(NOT_YET_SUPPLIED.has("terrain.height:gpu")).toBe(true);
    // No `supplies`, or one that says yes: refused all the same.
    expect(refusal(() => resolveViewerInputs(request([gpu])))).toBe(
      "input 'terrain.height': not supplied on the GPU",
    );
    expect(
      refusal(() =>
        resolveViewerInputs(request([gpu]), VIEWER_INPUTS, {
          supplies: () => true,
        }),
      ),
    ).toBe("input 'terrain.height': not supplied on the GPU");
    // Either side is fine for a plan that doesn't ask: the CPU supplies it.
    expect(
      resolveViewerInputs(request([{ ...gpu, side: undefined }])),
    ).toHaveLength(1);
  });

  it("refuses an input requested twice", () => {
    const height = { name: "terrain.height", type: "float", unit: "meters" };
    expect(refusal(() => resolveViewerInputs(request([height, height])))).toBe(
      "input 'terrain.height': requested twice",
    );
  });
});

describe("versions (styling-runtime.md, section 8)", () => {
  const height = { name: "terrain.height", type: "float", unit: "meters" };

  it("in 0.x reads its own version only, naming both", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(request([height], "cesium-viewer-inputs/0.2")),
      ),
    ).toBe(
      "unknown version 'cesium-viewer-inputs/0.2'; this viewer reads 'cesium-viewer-inputs/0.1' only (0.x is experimental: any 0.x release may change the inputs)",
    );
    expect(
      refusal(() => resolveViewerInputs(request([height], "viewer/0.1"))),
    ).toMatch(/isn't 'cesium-viewer-inputs\/<major>.<minor>'/);
  });

  it("reads a request strictly: an unknown field is refused", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(request([{ ...height, smoothing: 2 }])),
      ),
    ).toBe("input 'terrain.height': unknown field 'smoothing' on an input");
    expect(
      refusal(() => resolveViewerInputs({ ...request([height]), budget: 1 })),
    ).toBe("unknown field 'budget' on the request");
  });

  // From 1.0: a declaration at 1.1 that added an input in 1.1.
  const V1_1: ViewerInputDeclaration = {
    version: "cesium-viewer-inputs/1.1",
    inputs: [
      ...VIEWER_INPUTS.inputs.map((i) => ({
        ...i,
        since: "cesium-viewer-inputs/1.0",
      })),
      {
        name: "terrain.curvature",
        type: "float",
        unit: "ratio",
        rate: "vertex",
        cadence: "load",
        where: "cpu",
        since: "cesium-viewer-inputs/1.1",
        description: "A test entry.",
      },
    ],
    families: VIEWER_INPUTS.families.map((f) => ({
      ...f,
      since: "cesium-viewer-inputs/1.0",
    })),
  };
  const curvature = { name: "terrain.curvature", type: "float", unit: "ratio" };

  it("from 1.0, a minor adds: an older minor's request still resolves", () => {
    expect(() => checkViewerInputDeclaration(V1_1)).not.toThrow();
    expect(
      resolveViewerInputs(request([height], "cesium-viewer-inputs/1.0"), V1_1),
    ).toHaveLength(1);
  });

  it("from 1.0, an input newer than the request's version is refused by name", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([curvature], "cesium-viewer-inputs/1.0"),
          V1_1,
        ),
      ),
    ).toBe(
      "input 'terrain.curvature': added in 'cesium-viewer-inputs/1.1', after the request's 'cesium-viewer-inputs/1.0'",
    );
  });

  it("from 1.0, a newer minor's optional fields are ignored, and its new inputs refused by name", () => {
    const newer = "cesium-viewer-inputs/1.2";
    expect(
      resolveViewerInputs(
        { ...request([{ ...height, smoothing: 2 }], newer), budget: 1 },
        V1_1,
      ),
    ).toHaveLength(1);
    expect(
      refusal(() =>
        resolveViewerInputs(
          request(
            [{ name: "terrain.aspect", type: "float", unit: "radians" }],
            newer,
          ),
          V1_1,
        ),
      ),
    ).toBe(
      "input 'terrain.aspect': not an input of this viewer ('cesium-viewer-inputs/1.1')",
    );
  });

  it("from 1.0, another major is refused, naming both", () => {
    expect(
      refusal(() =>
        resolveViewerInputs(
          request([height], "cesium-viewer-inputs/2.0"),
          V1_1,
        ),
      ),
    ).toBe(
      "unknown major version 2 (format 'cesium-viewer-inputs/2.0'); this viewer reads major version 1",
    );
  });
});
