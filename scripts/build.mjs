// `npm run build` (CS-612): every package under packages/ built for
// publishing, then checked as it packs.
//
//   node scripts/build.mjs [--no-checks] [--keep-packed]
//
// 1. Declarations: one TypeScript program over every package's sources,
//    each file's `.d.ts` into its package's dist/types/, `@internal`
//    members stripped (scripts/build/declarations.mjs).
// 2. JavaScript: one Vite library build per package, from one shared
//    function (scripts/build/library.mjs): ES modules, one file per module,
//    dependencies external, into dist/.
// 3. The umbrella's browser build: every package bundled, into
//    packages/cesium/dist/browser/ (scripts/build/browser.mjs), and beside
//    it the classic-script build, `cesium-next.js`, a global for a page with
//    no module support of its own (scripts/build/classic.mjs, CS-363). The
//    browser build must hold the request path, credentials and fetch
//    provider in one file, ion's entry included (scripts/build/oneCopy.ts,
//    CS-1696).
// 4. The packed result: `npm pack` per package, then
//    scripts/checkDeclarations.mjs over every package, and publint and attw
//    on each tarball (scripts/build/pack.mjs). `--no-checks` skips them;
//    `--keep-packed` leaves the scratch folder and prints where.
//
// Development, the tests and Dyno don't need it: they run from source
// through the `@cesium/source` export condition. The bundle check
// (`npm run check:bundle`) builds its pages against this output.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBrowser } from "./build/browser.mjs";
import { buildClassic } from "./build/classic.mjs";
import { browserBuildProblems } from "./build/oneCopy.ts";
import { emitDeclarations, packageDirs } from "./build/declarations.mjs";
import { buildLibrary, readManifest } from "./build/library.mjs";
import { checkPacked } from "./build/pack.mjs";
import {
  OCCT_RULE,
  occtDependencyProblems,
  occtInstalledChains,
} from "./build/vitePluginOcct.ts";

const args = process.argv.slice(2);
const checks = !args.includes("--no-checks");
const keep = args.includes("--keep-packed");

const started = performance.now();
const step = (what) => {
  const t = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`build: ${what} (${t} s)`);
};

try {
  const dirs = packageDirs();
  for (const dir of dirs) {
    rmSync(join(dir, "dist"), { recursive: true, force: true });
  }
  step(`${dirs.length} packages: ${dirs.map((d) => readManifest(d).name).join(", ")}`);

  // No Open CASCADE among what the packages declare or install (CS-617).
  const occtProblems = [
    ...occtDependencyProblems(dirs.map((dir) => readManifest(dir))),
    ...dirs.flatMap((dir) => occtInstalledChains(dir)),
  ];
  if (occtProblems.length > 0) {
    throw new Error(`${occtProblems.join("; ")}: ${OCCT_RULE}`);
  }

  const byFolder = new Map(dirs.map((dir) => [basename(dir), dir]));
  const { files, kept } = emitDeclarations({
    dirs,
    write(folder, path, text) {
      const dir = byFolder.get(folder);
      if (!dir) {
        throw new Error(`build: declarations for an unknown package ${folder}`);
      }
      const file = join(dir, "dist", "types", path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
  });
  step(
    `declarations: ${files} files${kept.length > 0 ? `; @internal names kept for ./internal entries in ${kept.join(", ")}` : ""}`,
  );

  for (const dir of dirs) {
    const { modules, assets } = await buildLibrary(dir);
    step(
      `${readManifest(dir).name}: ${modules.length} modules, ${assets.length} assets`,
    );
  }

  await buildBrowser();
  step("browser build: packages/cesium/dist/browser");
  // One copy of the request path, credentials and fetch provider across the
  // entries, ion's among them (CS-1696): else ion's renewal wouldn't reach
  // the engine's requests.
  const copies = browserBuildProblems(
    fileURLToPath(new URL("../packages/cesium/dist/browser", import.meta.url)),
  );
  if (copies.length > 0) {
    throw new Error(
      `the browser build has more or fewer than one copy of: ${copies.join("; ")}`,
    );
  }
  step("browser build: one copy of the request path, credentials and fetch provider");

  await buildClassic();
  step("classic script: packages/cesium/dist/browser/cesium-next.js");

  if (checks) {
    await checkPacked(dirs, { keep });
    step("packed checks: checkDeclarations, publint and attw pass");
  }
} catch (error) {
  console.error(`build: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
