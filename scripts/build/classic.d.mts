import type { build } from "vite";

/** The error a worker start throws when the script can't tell its own URL. */
export const NO_SCRIPT_URL: string;

/**
 * The code the classic script runs first: it defines
 * `__cesiumNextScriptUrl` (the src of the `<script>` element running it, or
 * undefined), `__cesiumNextAssetBase` and `__cesiumNextReadScriptUrl()`.
 */
export function classicIntro(): string;

/**
 * Every `import.meta.url` in a parsed module, in source order, with whether
 * it is the base a worker starts from.
 */
export function importMetaUrls(
  ast: unknown,
): { start: number; end: number; worker: boolean }[];

/** The global the classic script defines. */
export const CLASSIC_GLOBAL: string;

/**
 * Builds the umbrella's classic script (`cesium-next.js`, the global
 * `CesiumNext`) into `outDir` (packages/cesium/dist/browser by default),
 * without emptying it.
 */
export function buildClassic(options?: {
  outDir?: string;
  logLevel?: "info" | "warn" | "error" | "silent";
}): ReturnType<typeof build>;
