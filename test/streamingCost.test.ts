// The streaming-cost baseline's classifier (CS-553): which modules of a built
// page count as the streaming code, and how the report adds them up.
import { expect, it } from "vitest";
import {
  streamingBaseline,
  streamingGroupOf,
  streamingReport,
} from "../scripts/build/streamingCost.ts";

const dist = "/work/packages/core/dist/";
const chunk = (fileName: string, sizes: Record<string, number>) => ({
  fileName,
  modules: Object.fromEntries(
    Object.entries(sizes).map(([id, renderedLength]) => [
      id,
      { renderedLength },
    ]),
  ),
});

it("sorts core's modules into the streaming, tiles and tile-parser groups", () => {
  expect(streamingGroupOf(`${dist}streaming/Tileset3D.js`)).toBe("streaming");
  expect(streamingGroupOf(`${dist}tiles/fullDetail.js`)).toBe("tiles");
  expect(streamingGroupOf(`${dist}io/gltfParse.js`)).toBe(
    "tile content parsers",
  );
  expect(streamingGroupOf(`${dist}io/decoders.js?worker`)).toBe(
    "tile content parsers",
  );
  // The job queue, the fetch provider and the globe serve every consumer.
  expect(streamingGroupOf(`${dist}io/Jobs.js`)).toBeUndefined();
  expect(streamingGroupOf(`${dist}globe/Globe.js`)).toBeUndefined();
  // Another package's folder of the same name is not core's.
  expect(
    streamingGroupOf("/work/packages/ui/dist/streaming/x.js"),
  ).toBeUndefined();
  // A Windows path reads the same.
  expect(
    streamingGroupOf("C:\\work\\packages\\core\\dist\\streaming\\Tile.js"),
  ).toBe("streaming");
});

it("adds the streaming files across chunks, largest first, against the whole page", () => {
  const baseline = streamingBaseline([
    chunk("main.js", {
      [`${dist}streaming/Tile.js`]: 1000,
      [`${dist}globe/Globe.js`]: 3000,
      [`${dist}io/glb.js`]: 500,
    }),
    chunk("shared.js", {
      [`${dist}streaming/Tileset3D.js`]: 4000,
      [`${dist}tiles/fullDetail.js`]: 250,
    }),
  ]);
  expect(baseline.files.map((f) => [f.file, f.bytes, f.chunk])).toEqual([
    ["streaming/Tileset3D.js", 4000, "shared.js"],
    ["streaming/Tile.js", 1000, "main.js"],
    ["io/glb.js", 500, "main.js"],
    ["tiles/fullDetail.js", 250, "shared.js"],
  ]);
  expect(baseline.groups).toEqual([
    { group: "streaming", files: 2, bytes: 5000 },
    { group: "tiles", files: 1, bytes: 250 },
    { group: "tile content parsers", files: 1, bytes: 500 },
  ]);
  expect(baseline.streamingBytes).toBe(5750);
  expect(baseline.pageBytes).toBe(8750);
});

it("reports a page with no streaming code as zero files, not as an error", () => {
  const baseline = streamingBaseline([
    chunk("main.js", { [`${dist}globe/Globe.js`]: 10 }),
  ]);
  expect(baseline.files).toEqual([]);
  expect(streamingReport(baseline)[0]).toContain("0 files, 0.0 KB rendered");
});

it("prints one line per file, each starting where checkBundle's report parses", () => {
  const lines = streamingReport(
    streamingBaseline([
      chunk("main.js", { [`${dist}streaming/Tile.js`]: 2048 }),
    ]),
  );
  expect(lines).toContain(
    "checkBundle: streaming file streaming/Tile.js: 2.0 KB (streaming, in main.js)",
  );
  // handbookData reads `main chunk`, `imported with it` and `lazy chunk`
  // lines: none of these may match them.
  expect(
    lines.filter((l) => /main chunk|imported with it|lazy chunk/.test(l)),
  ).toEqual([]);
});
