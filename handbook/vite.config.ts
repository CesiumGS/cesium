// The handbook's build (DESIGN.md): one self-contained HTML file, so it can be
// opened from disk, attached or hosted anywhere with nothing beside it.
//
// Only the export uses it (CS-1145): `npx @cesium/dyno docs export`, or the
// Docs page's "Export one page" in Dyno, regenerates the figures, builds the
// one file to hand out (handbook/dist/cesium-2.0-handbook-<date>-<commit>.html)
// and checks it for anything private. The handbook itself is Dyno's Docs page.
import { readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultClientConditions, defineConfig, type Plugin } from "vite";
import { skyPackGuard } from "../scripts/build/vitePluginSkyPack.ts";
import { occtGuard } from "../scripts/build/vitePluginOcct.ts";
import { findSecrets, findUnembeddedImages } from "../scripts/handbookData.mjs";
import {
  findDeviceData,
  localDeviceValues,
} from "../bench/suite/deviceGuard.mjs";

const here = fileURLToPath(new URL("./", import.meta.url));

/** The build's stamp, from the generated data. */
const meta = () =>
  (
    JSON.parse(readFileSync(join(here, "generated/data.json"), "utf8")) as {
      meta: { commit: string; generatedAt: string; dirty: boolean };
    }
  ).meta;

/**
 * Vite fills this placeholder after this config's plugins run. A single file
 * has nothing to preload, so it stays empty.
 */
const noPreload = (code: string) =>
  code.replaceAll("__VITE_PRELOAD__", "void 0");

/**
 * Moves the built script and styles into the page, stamps it, refuses it if it
 * holds a device's ID, hardware or configuration, a secret or needs an image
 * beside it, and names the file for handing out.
 */
function inlineIntoPage(): Plugin {
  return {
    name: "handbook-inline-into-page",
    enforce: "post",
    apply: "build",
    async generateBundle(_options, bundle) {
      const page = bundle["index.html"];
      if (!page || page.type !== "asset" || typeof page.source !== "string") {
        throw new Error("handbook: the build has no index.html");
      }
      let html = page.source;
      for (const [name, output] of Object.entries(bundle)) {
        if (output.type === "chunk") {
          const tag = new RegExp(
            `<script[^>]*src="[^"]*${name.replace(/^.*\//, "")}"[^>]*></script>`,
          );
          // A replacer function: `$` in the code stays literal.
          const code = noPreload(output.code).replaceAll(
            "</script",
            "<\\/script",
          );
          html = html.replace(tag, "");
          html = html.replace(
            "</body>",
            () => `<script type="module">${code}</script></body>`,
          );
          delete bundle[name];
        } else if (name.endsWith(".css")) {
          const tag = new RegExp(
            `<link[^>]*href="[^"]*${name.replace(/^.*\//, "")}"[^>]*>`,
          );
          const css = String(output.source).replaceAll("</style", "<\\/style");
          html = html.replace(tag, () => `<style>${css}</style>`);
          delete bundle[name];
        }
      }
      // A device's ID, hardware or configuration never goes in a page for
      // outside readers (CS-738): the alias and the class may.
      const devices = findDeviceData(html, { values: localDeviceValues() });
      if (devices.length > 0) {
        this.error(`the page would hold ${devices.join(", ")}`);
      }
      const { commit, generatedAt, dirty } = meta();
      html = html.replace(
        "</head>",
        `<meta name="cesium-handbook-build" content="${generatedAt} ${commit}${dirty ? " plus uncommitted changes" : ""}"></head>`,
      );
      const secrets = findSecrets(html);
      if (secrets.length > 0) {
        this.error(`the page would hold ${secrets.join(", ")}`);
      }
      const left = [
        ...Object.keys(bundle).filter((name) =>
          /\.(?:webp|png|jpe?g|gif|svg|avif)$/i.test(name),
        ),
        ...findUnembeddedImages(html),
      ];
      if (left.length > 0) {
        this.error(`the page would need images beside it: ${left.join(", ")}`);
      }
      page.source = html;
    },
    writeBundle({ dir = "dist" }) {
      const { commit, generatedAt, dirty } = meta();
      const name = `cesium-2.0-handbook-${generatedAt.slice(0, 10)}-${commit}${dirty ? "-dirty" : ""}.html`;
      renameSync(join(dir, "index.html"), join(dir, name));
      const mb = statSync(join(dir, name)).size / (1024 * 1024);
      console.log(`handbook: dist/${name}, ${mb.toFixed(2)} MB`);
    },
  };
}

export default defineConfig({
  root: here,
  // Its own cache: a dev server sharing the default one replaces the other's
  // bundled dependencies, and that server's pages then fail with a 504.
  cacheDir: join(here, "../node_modules/.vite-handbook"),
  base: "./",
  // No env file reaches this build: the page is for handing out.
  envDir: false,
  publicDir: false,
  // 2.0's packages resolve to their sources (the @cesium/source export
  // condition, which a release strips), so nothing needs a build first.
  resolve: { conditions: ["@cesium/source", ...defaultClientConditions] },
  plugins: [skyPackGuard(), occtGuard(), inlineIntoPage()],
  server: { host: "127.0.0.1", strictPort: true },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2023",
    // Everything in the one file.
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { codeSplitting: false } },
  },
});
