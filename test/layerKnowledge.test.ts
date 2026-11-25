// What each layer of the camera chain may know (frames-5 design, section 7.2;
// the public API review, section 15.2; CS-431). The renderer and the scene
// core name no reference frame, the animation core no `Instant`, the camera
// layer no library that answers for reference frames, the frames module no
// camera, and the application no render root. A failure names the layer and
// the name that leaked.
//
// Like test/importBoundary.test.ts, this reads sources, and each detector is
// first shown to flag a planted breach. A breach that exists today is listed
// in `KNOWN` with the move that mends it (for the API review, CS-102), so the
// list can't grow unseen; a listed breach that is gone fails too, so the list
// shrinks as the moves land.
//
// What it sees: the names an exported signature carries, and every name a
// file imports, re-exports with a star (followed to the module it loads, to
// three hops), or takes by a default or namespace import (`ns.Name` uses). It
// doesn't see a name used only in a body through a value it was handed. The
// body uses known today, for the API review to list by hand:
//   - render/view/clipTable.ts reads `set.frame.name` (a clip set's reference
//     frame, to word an error), so the GPU renderer knows a set has one. Move:
//     the clip planner hands the renderer a label with the set.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  LAYERS,
  OUTSIDE_THE_CHAIN,
  describeLeak,
  layerFiles,
  leakKey,
  leaksOf,
  type Layer,
  type Leak,
} from "./layerKnowledge.ts";
import { listTs, repo } from "./packageGraph.ts";

const CORE = "packages/core/src";

/** One move for the review: where the layer names what it may not, and what mends it. */
interface Breach {
  readonly layer: string;
  /** Each file, and the names it takes from the layer's blind side. */
  readonly leaks: Readonly<Record<string, readonly string[]>>;
  /** The proposed move. */
  readonly move: string;
  /** What the move breaks. */
  readonly breaks: string;
}

/**
 * The breaches of today, each with a proposed move for the API review
 * (CS-102). The scene core's are one family: the core reaches the frame
 * resolver's interface because the world holds the resolver the camera layer
 * asks. The moves keep the names the owner decides; none is made here.
 */
const KNOWN: readonly Breach[] = [
  {
    layer: "Scene core",
    leaks: {
      [`${CORE}/scene/World.ts`]: ["FrameKey"],
      [`${CORE}/scene/pick.ts`]: ["FrameKey"],
      [`${CORE}/scene/viewAnchors.ts`]: ["FrameKey"],
      [`${CORE}/scene/world/clips.ts`]: ["FrameKey", "FrameResolver"],
      [`${CORE}/scene/world/curvilinearClips.ts`]: [
        "FrameKey",
        "FrameResolver",
      ],
      [`${CORE}/scene/world/nodeResolver.ts`]: ["FrameKey", "FrameResolver"],
      [`${CORE}/scene/world/types.ts`]: ["FrameKey"],
    },
    move: "The world holds a resolver of places, not of reference frames: move `FrameKey` and `FrameResolver` out of `camera/` into the scene core as `PlaceKey` and `PlaceResolver` (the same `{ name }` and the same methods), and let the camera layer alias them to the names its callers know.",
    breaks:
      "`FrameKey` and `FrameResolver` are exported (api/surface.txt); `FrameKey` is named by 5 files of frames, 1 of measure, 1 example and 9 tests, `FrameResolver` by 3 files of frames and 4 tests. An alias keeps them all.",
  },
  {
    layer: "Scene core",
    leaks: {
      [`${CORE}/scene/World.ts`]: ["TransformFrameKey"],
      [`${CORE}/scene/world/transforms.ts`]: ["TransformFrameKey"],
      [`${CORE}/scene/world/types.ts`]: ["TransformFrameKey"],
      [`${CORE}/scene/world/worldScene.ts`]: ["TransformFrameKey"],
    },
    move: "`World.frameOf` hands out a transform node as a reference frame: rename `TransformFrameKey` to `TransformPlace` (a `PlaceKey` for a node) and keep `frameOf` as an alias until the examples move.",
    breaks:
      "`TransformFrameKey` is exported; `World.frameOf` is called by 8 examples, 4 files of frames and 6 tests.",
  },
  {
    layer: "Scene core",
    leaks: { [`${CORE}/scene/Camera.ts`]: ["FrameKey", "referenceFrame"] },
    move: "`Camera.record` and `CameraRecord.referenceFrame` label a pose with the reference frame it is in: take and return a `PlaceKey` (`root`), or move `record` to the camera layer, which is the one that knows the root.",
    breaks:
      "`CameraRecord.referenceFrame` is read by 3 tests; `Camera.record` is called by `View`, the engine's sources, the pick readback and `test/cameraRecord.test.ts`.",
  },
  {
    layer: "Scene core",
    leaks: { [`${CORE}/scene/View.ts`]: ["FrameKey", "renderRoot"] },
    move: "`View.renderRoot` (internal) is how the frames module reads the render root through a view. Drop the field: `placementOf` takes the root as an argument, from `engine.cameras.root(view)`.",
    breaks:
      "One reader, `packages/frames/src/placementQuery.ts`, and 1 test; nothing public.",
  },
  {
    layer: "Scene core",
    leaks: { [`${CORE}/scene/Engine.ts`]: ["FrameKey", "CameraLayer"] },
    move: "The engine is the composition root that builds the camera layer and the world's resolver: it isn't a row of section 7.2's table. Name it as the host in the table, or move the wiring into a `createEngine` in the umbrella. Its `frame?: FrameKey` options become `PlaceKey` with the rest.",
    breaks:
      "`Engine.cameras` (a `CameraLayer`) is public: 13 examples and 2 files of ui call `cameras.setRig`.",
  },
  {
    layer: "Frames module",
    leaks: { "packages/frames/src/placementQuery.ts": ["View"] },
    move: "`placementOf(world, draw, view, …)` takes a `View` to read the camera's render root and its anchor route: take the root and the route (see the `View.renderRoot` move) instead of the view.",
    breaks:
      "`placementOf` is exported by `@cesium/frames`; its callers are tests (`drawPlacement`, `tilesetFrame`) and the worker protocol's table; no example.",
  },
  {
    layer: "Frames module",
    leaks: { "packages/frames/src/attachSky.ts": ["Engine"] },
    move: "`attachSky(engine, …)` hands the sky to an engine: take the narrow interface it uses (the sky registry and the clock), not `Engine`, so the module stays free of the engine class.",
    breaks:
      "`attachSky` is exported by `@cesium/frames`; its callers are 3 files of ui and 3 tests, and they pass an engine, which still fits.",
  },
  {
    layer: "Frames module",
    leaks: { "packages/frames/src/presets.ts": ["Rig"] },
    move: "The rig presets (section 9.2) are rig data built from two-vector reference frames, so they know `Rig`. Either the table lets the frames module know the rig's shape (a data type), or the presets move to the camera layer's side (`@cesium/ui`, or an entry of `@cesium/core` that takes reference frames as arguments).",
    breaks:
      "`rigPreset` and its types are exported by `@cesium/frames`; its callers are 3 tests, no example and no file of ui.",
  },
];

/** The keys the list covers: layer, file and name. */
const knownKeys = new Map(
  KNOWN.flatMap((b) =>
    Object.entries(b.leaks).flatMap(([file, names]) =>
      names.map(
        (name) => [leakKey({ layer: b.layer, file, name }), b] as const,
      ),
    ),
  ),
);

const read = (file: string) => readFileSync(join(repo, file), "utf8");

/** Every leak of `layer` in its files as they are. */
function repositoryLeaks(layer: Layer): Leak[] {
  return leaksOf(
    layer,
    new Map(layerFiles(layer).map((file) => [file, read(file)] as const)),
  );
}

const layerNamed = (name: string) => LAYERS.find((l) => l.name === name)!;

describe("what each layer of the camera chain may know", () => {
  for (const layer of LAYERS) {
    const leaks = repositoryLeaks(layer);
    it(`${layer.name} names nothing new it may not know`, () => {
      const unlisted = leaks.filter((l) => !knownKeys.has(leakKey(l)));
      expect(
        unlisted.map((l) => describeLeak(l, layer)),
        "a breach to mend, or to list in KNOWN with its move",
      ).toEqual([]);
    });
    it(`${layer.name} has no listed breach that is gone`, () => {
      const live = new Set(leaks.map(leakKey));
      const gone = [...knownKeys.keys()].filter(
        (key) => key.startsWith(`${layer.name} |`) && !live.has(key),
      );
      expect(
        gone,
        "listed in KNOWN, but no longer a breach: delete it",
      ).toEqual([]);
    });
  }

  it("places every folder of the core in a layer or outside the chain, with why", () => {
    const placed = new Set(
      LAYERS.flatMap((l) => l.dirs)
        .filter((d) => d.startsWith(`${CORE}/`))
        .map((d) => d.slice(CORE.length + 1).split("/")[0]!),
    );
    const folders = readdirSync(join(repo, CORE), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    const outside = new Set(Object.keys(OUTSIDE_THE_CHAIN));
    expect(
      folders.filter((f) => !placed.has(f) && !outside.has(f)),
      "a folder of the core in no layer: place it, or say why it is outside",
    ).toEqual([]);
    expect(
      [...outside].filter((f) => placed.has(f) || !folders.includes(f)),
      "listed outside, but it is a layer's or gone",
    ).toEqual([]);
    for (const [folder, why] of Object.entries(OUTSIDE_THE_CHAIN)) {
      expect(why.length, folder).toBeGreaterThan(15);
    }
  });

  it("lists each breach once, in a file its layer owns", () => {
    for (const b of KNOWN) {
      const layer = layerNamed(b.layer);
      const owned = new Set(layerFiles(layer));
      for (const file of Object.keys(b.leaks)) {
        expect(owned.has(file), `${b.layer}: ${file}`).toBe(true);
      }
      expect(b.move.length, `${b.layer}: its move`).toBeGreaterThan(40);
      expect(b.breaks.length, `${b.layer}: what it breaks`).toBeGreaterThan(10);
    }
    const keys = KNOWN.flatMap((b) =>
      Object.entries(b.leaks).flatMap(([f, names]) =>
        names.map((n) => leakKey({ layer: b.layer, file: f, name: n })),
      ),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("the camera layer names no library, the animation core no Instant", () => {
    // The two rows with nothing listed: they hold today, and this holds them.
    expect(repositoryLeaks(layerNamed("Camera layer"))).toEqual([]);
    expect(repositoryLeaks(layerNamed("Animation core"))).toEqual([]);
    expect(repositoryLeaks(layerNamed("Frame resolver"))).toEqual([]);
    expect(repositoryLeaks(layerNamed("GPU renderer"))).toEqual([]);
  });
});

describe("the detector flags a planted breach, naming the layer and the name", () => {
  const plant = (layerName: string, file: string, text: string) =>
    leaksOf(layerNamed(layerName), new Map([[file, text]])).map((l) =>
      describeLeak(l, layerNamed(layerName)),
    );

  it("a renderer that imports the reference frames' errors", () => {
    expect(
      plant(
        "GPU renderer",
        `${CORE}/render/x.ts`,
        'import { FrameUnavailableError } from "../camera/frameResolver.ts";\n',
      ),
    ).toEqual([
      expect.stringMatching(
        /^GPU renderer knows FrameUnavailableError \(import, .*render\/x\.ts:1\)/,
      ),
    ]);
  });
  it("a renderer that exports a render root", () => {
    expect(
      plant(
        "GPU renderer",
        `${CORE}/render/x.ts`,
        "export interface Pass { readonly renderRoot: string }\n",
      ),
    ).toEqual([
      expect.stringMatching(/^GPU renderer knows renderRoot \(signature/),
    ]);
  });
  it("a scene core that exports a reference frame's key", () => {
    expect(
      plant(
        "Scene core",
        `${CORE}/scene/x.ts`,
        "export function place(frame: FrameKey): void {}\n",
      ),
    ).toEqual([
      expect.stringMatching(/^Scene core knows FrameKey \(signature/),
    ]);
  });
  it("an animation core that takes an Instant, or the time library", () => {
    expect(
      plant(
        "Animation core",
        `${CORE}/animation/x.ts`,
        'import type { Instant } from "@cesium/time";\nexport const at = (t: Instant) => t;\n',
      ),
    ).toEqual([
      expect.stringMatching(/^Animation core knows @cesium\/time \(import/),
      expect.stringMatching(/^Animation core knows Instant \(import/),
    ]);
  });
  it("a camera layer that imports the frames module", () => {
    expect(
      plant(
        "Camera layer",
        `${CORE}/camera/x.ts`,
        'import { Frames } from "@cesium/frames";\n',
      ),
    ).toEqual([
      expect.stringMatching(/^Camera layer knows @cesium\/frames \(import/),
    ]);
  });
  it("a frames module that takes a rig or a camera", () => {
    expect(
      plant(
        "Frames module",
        "packages/frames/src/x.ts",
        "export function look(camera: Camera, rig: Rig): void {}\n",
      ),
    ).toEqual([
      expect.stringMatching(/^Frames module knows Camera \(signature/),
      expect.stringMatching(/^Frames module knows Rig \(signature/),
    ]);
  });
  const files = new Map([
    [
      `${CORE}/camera/frameResolver.ts`,
      "export interface FrameKey { readonly name: string }\nexport class Rig {}\n",
    ],
    [`${CORE}/camera/barrel.ts`, 'export * from "./frameResolver.ts";\n'],
    [`${CORE}/camera/dflt.ts`, "export default class FrameResolver {}\n"],
  ]);
  const plantWith = (layerName: string, file: string, text: string) =>
    leaksOf(layerNamed(layerName), new Map([[file, text]]), (f) =>
      files.get(f),
    ).map((l) => describeLeak(l, layerNamed(layerName)));

  it("a renderer that re-exports a module's names with a star", () => {
    expect(
      plantWith(
        "GPU renderer",
        `${CORE}/render/x.ts`,
        'export * from "../camera/barrel.ts";\n',
      ),
    ).toEqual([
      expect.stringMatching(
        /^GPU renderer knows FrameKey \(import, .*x\.ts:1\)/,
      ),
      expect.stringMatching(/^GPU renderer knows Rig \(import/),
    ]);
  });
  it("a renderer that takes a banned default export under another name", () => {
    expect(
      plantWith(
        "GPU renderer",
        `${CORE}/render/x.ts`,
        'import Thing from "../camera/dflt.ts";\nexport const t = Thing;\n',
      ),
    ).toEqual([
      expect.stringMatching(/^GPU renderer knows FrameResolver \(import/),
    ]);
  });
  it("a renderer that takes a default import named for a reference frame", () => {
    expect(
      plantWith(
        "GPU renderer",
        `${CORE}/render/x.ts`,
        'import FrameKey from "./k.ts";\n',
      ),
    ).toEqual([expect.stringMatching(/^GPU renderer knows FrameKey \(import/)]);
  });
  it("a renderer that reaches a name through a namespace import", () => {
    expect(
      plantWith(
        "GPU renderer",
        `${CORE}/render/x.ts`,
        'import * as camera from "../camera/frameResolver.ts";\nlet k: camera.FrameKey;\nconst r = new camera.Rig();\n',
      ),
    ).toEqual([
      expect.stringMatching(
        /^GPU renderer knows FrameKey \(import, .*x\.ts:2\)/,
      ),
      expect.stringMatching(/^GPU renderer knows Rig \(import, .*x\.ts:3\)/),
    ]);
  });
  it("a namespace import of a library, and a star re-export of one, name the module", () => {
    expect(
      plant(
        "Camera layer",
        `${CORE}/camera/x.ts`,
        'import * as time from "@cesium/time";\nexport * from "@cesium/frames";\n',
      ),
    ).toEqual([
      expect.stringMatching(/^Camera layer knows @cesium\/time \(import/),
      expect.stringMatching(/^Camera layer knows @cesium\/frames \(import/),
    ]);
  });
  it("a body and a private member are not a signature", () => {
    expect(
      plant(
        "Scene core",
        `${CORE}/scene/x.ts`,
        "export class A { private k: FrameKey; run(): void { const r: FrameResolver = f(); } }\n",
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The application: it names no render root.

/** The types whose `root` is a view's render root. */
const ROOT_CARRIERS = new Set(["CorePick", "PickTick"]);

/**
 * Where `text` names a render root: `renderRoot`, a call of
 * `cameras.root(…)`, or `.root` on a name declared with a type that carries
 * one (`CorePick`). Syntax only: a pick passed through an untyped value is
 * missed.
 */
export function renderRootUses(
  file: string,
  text: string,
): { line: number; what: string }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const carriers = new Set<string>();
  const out: { line: number; what: string }[] = [];
  const lineOf = (n: ts.Node) =>
    source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
  const typeName = (t: ts.TypeNode | undefined) =>
    t && ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName)
      ? t.typeName.text
      : undefined;
  const collect = (node: ts.Node) => {
    if (
      (ts.isParameter(node) ||
        ts.isVariableDeclaration(node) ||
        ts.isPropertyDeclaration(node) ||
        ts.isPropertySignature(node)) &&
      ts.isIdentifier(node.name) &&
      ROOT_CARRIERS.has(typeName(node.type) ?? "")
    ) {
      carriers.add(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === "renderRoot") {
      out.push({ line: lineOf(node), what: "renderRoot" });
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "root" &&
      ((ts.isPropertyAccessExpression(node.expression.expression) &&
        node.expression.expression.name.text === "cameras") ||
        (ts.isIdentifier(node.expression.expression) &&
          node.expression.expression.text === "cameras"))
    ) {
      out.push({ line: lineOf(node), what: "cameras.root(…)" });
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "root" &&
      ((ts.isIdentifier(node.expression) &&
        carriers.has(node.expression.text)) ||
        (ts.isPropertyAccessExpression(node.expression) &&
          carriers.has(node.expression.name.text)))
    ) {
      out.push({
        line: lineOf(node),
        what: `${node.expression.getText(source)}.root`,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

describe("the application names no render root", () => {
  const files = ["examples", "demo", "standalone"].flatMap((d) => listTs(d));
  it("holds in examples, the demo and the standalone pages", () => {
    expect(files.length).toBeGreaterThan(100);
    const uses = files.flatMap((file) =>
      renderRootUses(file, read(file)).map(
        (u) =>
          `Application knows ${u.what} (${file}:${u.line}); it knows nothing of the render root`,
      ),
    );
    expect(uses).toEqual([]);
  });
  it("the detector flags a planted breach", () => {
    expect(
      renderRootUses(
        "examples/x/main.ts",
        [
          "import type { CorePick } from '@cesium/core';",
          "export function f(pick: CorePick, engine: E) {",
          "  engine.cameras.root(view);",
          "  return pick.root;",
          "}",
          "const r = view.renderRoot;",
        ].join("\n"),
      ),
    ).toEqual([
      { line: 3, what: "cameras.root(…)" },
      { line: 4, what: "pick.root" },
      { line: 6, what: "renderRoot" },
    ]);
  });
  it("leaves another `root` (an element, a tree) alone", () => {
    expect(
      renderRootUses(
        "examples/x/main.ts",
        "const a = panel.root; function g(tree: Tree) { return tree.root; }",
      ),
    ).toEqual([]);
  });
});
