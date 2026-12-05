/** The parts of the API the API review has audited (checkDeclarations --only). */
export const AUDITED: readonly string[];

/** `manifest` as a release publishes it: no `@cesium/source` condition. */
export function publishedManifest<T extends { exports?: unknown }>(manifest: T): T;

/** The package whose entry points have a browser build. */
export const BROWSER_PACKAGE: string;

/**
 * The problems with the umbrella's `browser` export condition: each entry
 * point names its browser build file, the condition sits between `types`
 * and `default`, every browser entry has an export, and each file is in the
 * tarball. Other packages have none to check.
 */
export function browserExportProblems(
  manifest: { name: string; exports?: Record<string, unknown> },
  entryNames: readonly string[],
  files: readonly string[],
): string[];

/**
 * Packages whose files a package copies into its dist/ as assets and pins
 * as a devDependency: the package's folder in the repository, and each
 * file by its source name and the packed path it must match.
 */
export const BUNDLED_PACKAGES: Readonly<
  Record<
    string,
    {
      readonly dir: string;
      readonly files: readonly { readonly source: string; readonly packed: RegExp }[];
    }
  >
>;

/**
 * The problems with what a packed package carries of the packages it pins
 * in BUNDLED_PACKAGES: an exact pin at the pinned package's version, and
 * each of its files once in the tarball, byte for byte.
 */
export function bundledProblems(
  manifest: { name: string; devDependencies?: Record<string, string> },
  files: readonly string[],
  readPacked: (file: string) => Buffer,
  readSource: (dir: string, file: string) => Buffer,
): string[];

/**
 * The entries of a manifest's `files` that match nothing in the tarball's
 * file list (`packed`, paths relative to the package). An entry with a glob
 * character is left to npm.
 */
export function missingFiles(
  listed: readonly string[],
  packed: readonly string[],
): string[];

/**
 * What a package's listed-but-missing files mean: nothing when none are
 * missing, a report while the package is private, a failure once it isn't.
 */
export function missingFilesVerdict(
  manifest: { name: string; private?: boolean },
  missing: readonly string[],
): { verdict: "none" } | { verdict: "report" | "fail"; line: string };

/**
 * Packs and checks every package; throws when any check fails. Returns the
 * private packages' listed-but-missing files, and with `keep`, the scratch
 * folder and each package unpacked as it publishes.
 */
export function checkPacked(
  packageDirs: readonly string[],
  options?: { log?: (line: string) => void; keep?: boolean },
): Promise<{
  lacking: { name: string; missing: string[] }[];
  work?: string;
  packed?: { name: string; dir: string; tarball: string }[];
}>;
