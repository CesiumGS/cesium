// What the streaming code costs an application that has no tileset: which
// modules of the packages' built output a page pulls in from it, and their
// bytes, file by file (CS-553, the baseline the content-source seam's work is
// checked against, docs/design/content-source-seam.md "Entry points and the
// bundle"). `scripts/checkBundle.mjs` feeds it the chunks of the globe-only
// Viewer page, which loads no tileset.
//
// A module's size here is the bytes Rollup rendered for it after tree
// shaking and before the minifier, which sizes only whole chunks. So the
// files' figures add up to the group's share of the page, in unminified
// bytes; they don't add up to the chunk's minified size.

/** A built chunk, as far as this report reads one (Rollup's `OutputChunk`). */
export interface ChunkLike {
  fileName: string;
  modules: Record<string, { renderedLength: number }>;
}

/** The part of the streaming code a module belongs to. */
export type StreamingGroup = "streaming" | "tiles" | "tile content parsers";

/** One module of the streaming code that the page loads, with its bytes. */
export interface StreamingFile {
  /** The module's path inside core's dist/, such as `streaming/Tileset3D.js`. */
  file: string;
  group: StreamingGroup;
  /** Rendered bytes: after tree shaking, before the minifier. */
  bytes: number;
  /** The chunk that holds it. */
  chunk: string;
}

export interface StreamingBaseline {
  /** Largest first, so the cost reads from the top. */
  files: StreamingFile[];
  /** Bytes per group, in the order of `GROUPS`. */
  groups: { group: StreamingGroup; files: number; bytes: number }[];
  /** All the streaming code's bytes in the page. */
  streamingBytes: number;
  /** The rendered bytes of every module of the page, for the share. */
  pageBytes: number;
}

const GROUPS: readonly StreamingGroup[] = [
  "streaming",
  "tiles",
  "tile content parsers",
];

/**
 * The modules of core's io/ that read a tile's content: glTF and GLB, the
 * composite tile, feature tables and batch tables, and the WASM decoders
 * (Draco, Basis) the glTF reader loads. The others in io/ (the job queue,
 * fetch provider, ion, iTwin) serve the globe and every other consumer.
 */
const TILE_PARSERS =
  /^io\/(?:glb|gltfParse|gltfTypes|gltfLights|composite|features|decoders)\.js$/;

/** The streaming group a module id belongs to, or `undefined`. */
export function streamingGroupOf(id: string): StreamingGroup | undefined {
  const file = coreFile(id);
  if (file === undefined) {
    return undefined;
  }
  if (file.startsWith("streaming/")) {
    return "streaming";
  }
  if (file.startsWith("tiles/")) {
    return "tiles";
  }
  return TILE_PARSERS.test(file) ? "tile content parsers" : undefined;
}

/**
 * A module id's path inside core's dist/ (a query and backslashes removed),
 * or `undefined` for a module of another package.
 */
function coreFile(id: string): string | undefined {
  const path = id.replace(/\?.*$/, "").replace(/\\/g, "/");
  const at = path.lastIndexOf("/core/dist/");
  return at < 0 ? undefined : path.slice(at + "/core/dist/".length);
}

/** The streaming code in `chunks` (what a page loads), file by file. */
export function streamingBaseline(chunks: ChunkLike[]): StreamingBaseline {
  const files: StreamingFile[] = [];
  let pageBytes = 0;
  for (const chunk of chunks) {
    for (const [id, info] of Object.entries(chunk.modules)) {
      pageBytes += info.renderedLength;
      const group = streamingGroupOf(id);
      if (group !== undefined) {
        files.push({
          file: coreFile(id) ?? id,
          group,
          bytes: info.renderedLength,
          chunk: chunk.fileName,
        });
      }
    }
  }
  files.sort((a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file));
  const groups = GROUPS.map((group) => {
    const own = files.filter((f) => f.group === group);
    return {
      group,
      files: own.length,
      bytes: own.reduce((n, f) => n + f.bytes, 0),
    };
  });
  return {
    files,
    groups,
    streamingBytes: groups.reduce((n, g) => n + g.bytes, 0),
    pageBytes,
  };
}

const kb = (bytes: number) => (bytes / 1024).toFixed(1);

/** The report's lines, each starting `checkBundle: streaming`, for the console. */
export function streamingReport(baseline: StreamingBaseline): string[] {
  const { files, groups, streamingBytes, pageBytes } = baseline;
  const share =
    pageBytes > 0 ? ((100 * streamingBytes) / pageBytes).toFixed(1) : "0.0";
  const lines = [
    `checkBundle: streaming code in what a globe-only Viewer page loads (no tileset): ${files.length} files, ${kb(streamingBytes)} KB rendered, ${share}% of the page's ${kb(pageBytes)} KB (rendered bytes: after tree shaking, before the minifier)`,
  ];
  for (const g of groups) {
    lines.push(
      `checkBundle: streaming group ${g.group}: ${g.files} files, ${kb(g.bytes)} KB`,
    );
  }
  for (const f of files) {
    lines.push(
      `checkBundle: streaming file ${f.file}: ${kb(f.bytes)} KB (${f.group}, in ${f.chunk})`,
    );
  }
  return lines;
}
