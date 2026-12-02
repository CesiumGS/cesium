// A Vite module runner for setup's design-globe generator (plan 4b Task 14).
// The generator imports the library's TypeScript, and Node's type stripping
// can't load all of it: the frames layer uses parameter properties, and
// `geographiclib-geodesic` is CommonJS that Node can't give named exports
// for. Vite transforms the TypeScript, as the dev server and Vitest do, and
// the CommonJS package is served through a small ES module that `require`s
// it. Nothing is written to disk (no dependency optimization).
//
// A CommonJS package is found from the file that imports it, as Node and
// Vite find any dependency, so a package that only one workspace package
// declares (pnpm installs it in that package's node_modules, not at the
// root) resolves for that package's sources (CS-1728).
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { createRunnableDevEnvironment, resolveConfig } from "vite";

/** CommonJS packages the library imports by name. */
const COMMONJS = ["geographiclib-geodesic"];
const PREFIX = "\0commonjs:";

/**
 * The file a CommonJS package's name resolves to from the file `importer`,
 * else from `root`. A Vite importer may carry a query or be a virtual id;
 * those fall back to the root.
 *
 * @param {string} name
 * @param {string | undefined} importer
 * @param {string} root
 */
function resolveFrom(name, importer, root) {
  const file = importer?.split("?")[0];
  const from =
    file && isAbsolute(file) && !file.startsWith("\0")
      ? file
      : join(root, "package.json");
  return createRequire(from).resolve(name);
}

/**
 * A runner over `root` (the package): `import(path)` loads a module and its
 * TypeScript imports; `close()` ends it. Keep it open while the imported
 * code runs: it loads Node built-ins on demand through the runner.
 *
 * @param {string} root
 * @returns {Promise<{ import(path: string): Promise<any>, close(): Promise<void> }>}
 */
export async function moduleRunner(root) {
  const commonjs = {
    name: "design-tiles-commonjs",
    enforce: "pre",
    resolveId(id, importer) {
      return COMMONJS.includes(id)
        ? `${PREFIX}${resolveFrom(id, importer, root)}`
        : undefined;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) {
        return undefined;
      }
      const file = id.slice(PREFIX.length);
      const exported = Object.keys(createRequire(file)(file)).filter((key) =>
        /^[A-Za-z_$][\w$]*$/.test(key),
      );
      return [
        `import { createRequire } from "node:module";`,
        `const pkg = createRequire(${JSON.stringify(file)})(${JSON.stringify(file)});`,
        `export default pkg;`,
        ...exported.map((key) => `export const ${key} = pkg.${key};`),
      ].join("\n");
    },
  };
  const config = await resolveConfig(
    {
      configFile: false,
      envDir: false,
      root,
      logLevel: "warn",
      plugins: [commonjs],
      optimizeDeps: { noDiscovery: true, include: [] },
      environments: {
        designTiles: {
          consumer: "server",
          dev: { moduleRunnerTransform: true },
          optimizeDeps: { noDiscovery: true, include: [] },
          resolve: {
            external: true,
            // 2.0's packages run from source (their @cesium/source
            // condition), not from a build they don't have.
            noExternal: [...COMMONJS, /^@cesium\//],
            mainFields: [],
            conditions: ["@cesium/source", "node"],
          },
        },
      },
    },
    "serve",
  );
  // Vite's Environment API (as in Vite 8.0.16, the version pinned here; the
  // same steps as its own `runnerImport`, kept open). It is marked
  // experimental, so a Vite upgrade may need this file updated.
  const environment = createRunnableDevEnvironment("designTiles", config, {
    runnerOptions: { hmr: { logger: false } },
    hot: false,
  });
  await environment.init();
  return {
    import: (path) => environment.runner.import(path),
    close: () => environment.close(),
  };
}
