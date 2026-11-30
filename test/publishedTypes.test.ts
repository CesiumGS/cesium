// Consumer probes against the published declarations (CS-1049, row 5's
// `test/publishedTypes.test.ts`): each probe is code an outside module
// writes against `@cesium/core`, compiled over the declarations the build
// emits with `@internal` stripped. A public signature that names an internal
// member, or a capability a consumer can't satisfy, fails its probe. Row 5
// (CS-1512) adds the content seam's probes here.
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { declarationConfig } from "../scripts/build/declarations.mjs";
import { emittedDeclarations } from "./emittedDeclarations.ts";

const root = join(import.meta.dirname, "..", "packages");
/** TypeScript names files with forward slashes, whatever the platform. */
const slash = (path: string) => path.split(sep).join("/");
/** In memory only, under a folder no package uses. */
const OUT = "never-written-declarations";

/** The packages' entry points, by name, as the build emits them. */
const ENTRIES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    ["core", "time", "frames", "crs", "measure", "ui"].map((name) => [
      `@cesium/${name}`,
      `${name}/index`,
    ]),
  ),
  ...Object.fromEntries(
    ["core", "frames", "crs"].map((name) => [
      `@cesium/${name}/internal`,
      `${name}/internal`,
    ]),
  ),
};

/**
 * Each probe's diagnostics, compiled over the emitted declarations with
 * skipLibCheck off.
 */
function compileProbes(
  probes: Readonly<Record<string, string>>,
): Record<string, string[]> {
  const { options } = declarationConfig();
  const virtual = new Map<string, string>();
  // Emitted once per set of sources (test/emittedDeclarations.ts).
  for (const [file, text] of emittedDeclarations().files) {
    virtual.set(slash(join(root, OUT, file)), text);
  }
  const files = Object.keys(probes).map((name) =>
    slash(join(root, OUT, `${name}.ts`)),
  );
  Object.entries(probes).forEach(([name, text]) =>
    virtual.set(slash(join(root, OUT, `${name}.ts`)), text),
  );
  const host = ts.createCompilerHost({ ...options, skipLibCheck: false });
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (f) => virtual.has(f) || fileExists(f);
  const out = `${slash(join(root, OUT))}/`;
  const directoryExists = host.directoryExists?.bind(host);
  host.directoryExists = (d) =>
    `${slash(d)}/`.startsWith(out) || (directoryExists?.(d) ?? false);
  host.readFile = (f) => virtual.get(f) ?? readFile(f);
  host.getSourceFile = (f, languageVersion, ...rest) =>
    virtual.has(f)
      ? ts.createSourceFile(f, virtual.get(f)!, languageVersion, true)
      : getSourceFile(f, languageVersion, ...rest);
  const program = ts.createProgram(
    files,
    {
      ...options,
      declaration: false,
      emitDeclarationOnly: false,
      noEmit: true,
      skipLibCheck: false,
      rootDir: undefined,
      paths: Object.fromEntries(
        Object.entries(ENTRIES).map(([name, entry]) => [
          name,
          [slash(join(root, OUT, `${entry}.d.ts`))],
        ]),
      ),
      types: ["@webgpu/types"],
    },
    host,
  );
  const found: Record<string, string[]> = {};
  for (const [name] of Object.entries(probes)) {
    const file = slash(join(root, OUT, `${name}.ts`));
    found[name] = ts
      .getPreEmitDiagnostics(program, program.getSourceFile(file))
      .filter((d) => d.file?.fileName === file)
      .map(
        (d) =>
          `${relative(join(root, OUT), d.file!.fileName)}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`,
      );
  }
  return found;
}

/**
 * A render feature registered from outside the engine (CS-848, row 2): it
 * draws through its context, adds a scene pass and a post pass, gives splat
 * IDs and a ray adapter as functions, and ends with `dispose()`.
 */
const REGISTRATION = `
import {
  MaterialFlags,
  pickRenderFeatures,
  registerRenderFeature,
  type Engine,
  type RenderFeature,
  type RenderFeatureRegistration,
  type RenderFeatureStageHandle,
  type View,
  type World,
} from "@cesium/core";

declare const engine: Engine;
declare const world: World;
declare const view: View;

const feature: RenderFeature = {
  id: "probe:splats",
  renderer: "webgpu",
  declares: {
    ids: { kind: "splats", samples: () => [] },
    rays: { kind: "adapter", castRay: () => undefined },
    shadows: "none",
  },
  create({ draws, materials }) {
    const mesh = draws.addMesh({
      positions: new Float32Array(9),
      indices: new Uint32Array([0, 1, 2]),
    });
    const material = materials.add({
      baseColor: [1, 1, 1, 0.5],
      flags: MaterialFlags.alphaBlend | MaterialFlags.blendedOnly,
    });
    const draw = draws.addDraw({ mesh, material, origin: new Float64Array(3) });
    let handle: RenderFeatureStageHandle | undefined;
    return {
      sync(rows) {
        void rows.map((batch) => batch.count);
      },
      register(slots, info) {
        void info.viewBit;
        slots.add({
          slot: "translucent",
          name: "splats",
          reads: ["depth"],
          writes: ["color"],
          draws: [draw],
        });
        handle = slots.add({
          slot: "scene",
          name: "tint",
          reads: ["color"],
          writes: ["color"],
          stage: {
            kind: "look",
            label: "tint (a look)",
            shader: "fn postStage(input: PostInput) -> vec4<f32> { return postColorAt(input.pixel); }",
            uniforms: { gain: { type: "f32", value: 1 } },
          },
        });
      },
      dispose() {
        handle?.setEnabled(false);
        draws.removeDraw(draw);
        materials.remove(material);
        draws.removeMesh(mesh);
      },
    };
  },
};

const registration: RenderFeatureRegistration = registerRenderFeature(
  engine,
  world,
  feature,
);
const picks = pickRenderFeatures(engine, view, 1, 2, { top: 3, nearerThan: 10 });
void picks[0]?.coverage;
registration.refresh();
registration.dispose();
`;

/** What a probe's declarations must refuse: gone in row 2, or internal. */
const REFUSED = `
import { registerRenderFeature, type Engine, type World } from "@cesium/core";
declare const engine: Engine;
declare const world: World;
const registration = registerRenderFeature(engine, world, {
  id: "x",
  renderer: "webgpu",
  declares: { ids: "none", rays: "skipped", shadows: "none" },
  create: () => ({ register() {}, dispose() {} }),
});
// Gone in row 2: rows are routed by the custom sink's ID.
registration.follow(undefined as never);
// Internal: the engine's device.
void engine.device;
`;

it("a render feature registered from outside the engine compiles against the published declarations, and what they don't hold fails (CS-848)", () => {
  // One emit for every probe: the declarations of every package.
  const found = compileProbes({
    registration: REGISTRATION,
    refused: REFUSED,
  });
  expect(found.registration).toEqual([]);
  // A positive control: the probe reads the declarations, so a pass isn't
  // empty by mistake.
  const refused = found.refused!.join("\n");
  expect(refused).toMatch(
    /Property 'follow' does not exist on type 'RenderFeatureRegistration'/,
  );
  expect(refused).toMatch(/Property 'device' does not exist on type 'Engine'/);
}, 480_000);
