// The sky pack's step in `npm run setup` (CS-1706, scripts/setupSky.mjs):
// a missing or out-of-date pack is fetched and built, a current one is left
// alone, `--no-sky` leaves it out, and a failed fetch is a warning that does
// not stop the rest. A temporary store and fake fetch and build functions: no
// network, no data.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { SKY_PACK_FORMAT } from "../packages/core/src/atmosphere/skyPack.ts";
import {
  NO_SKY_FLAG,
  SETUP_PACK_NAME,
  ensureSkyPack,
  setupSummary,
  skyDisabled,
} from "../scripts/setupSky.mjs";
import { DEFAULT_RECIPE, RECIPES } from "../scripts/skyPack/recipes.mjs";

const work = mkdtempSync(join(tmpdir(), "setup-sky-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

let store = "";
let counter = 0;
beforeEach(() => {
  store = join(work, `store-${counter++}`);
  mkdirSync(store, { recursive: true });
});

/** Writes a pack manifest recording `format`, as a build would. */
function writePack(format: number | undefined): string {
  const dir = join(store, "packs", SETUP_PACK_NAME);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({ format, distributable: false }),
  );
  return dir;
}

/** Fakes that record their calls; `fail` names the step that throws. */
function fakes(fail?: "fetch" | "build") {
  const calls: string[] = [];
  const lines: string[] = [];
  const built: Record<string, unknown>[] = [];
  return {
    calls,
    lines,
    built,
    options: {
      store,
      log: (line: string) => lines.push(line),
      fetchSources: async (recipe: string) => {
        calls.push(`fetch ${recipe}`);
        if (fail === "fetch") {
          throw new Error("getaddrinfo ENOTFOUND svs.gsfc.nasa.gov");
        }
        return { points: "p.exr", background: "b.exr", catalog: "c.csv" };
      },
      buildPack: (options: Record<string, unknown>) => {
        calls.push("build");
        built.push(options);
        if (fail === "build") {
          throw new Error('the catalog has no "ra" column');
        }
        return {};
      },
    },
  };
}

describe("setup's sky pack step", () => {
  it("fetches and builds the default recipe when no pack is there", async () => {
    const f = fakes();
    const result = await ensureSkyPack(f.options);
    expect(result).toEqual({ state: "built" });
    expect(f.calls).toEqual([`fetch ${DEFAULT_RECIPE}`, "build"]);
    expect(f.built[0]).toMatchObject({
      outDir: join(store, "packs", SETUP_PACK_NAME),
      recipe: DEFAULT_RECIPE,
      files: { points: "p.exr", background: "b.exr", catalog: "c.csv" },
    });
  });

  it("names the sources it fetched and says the pack is for local use only", async () => {
    const f = fakes();
    await ensureSkyPack(f.options);
    const text = f.lines.join("\n");
    for (const source of RECIPES[DEFAULT_RECIPE]?.sources ?? []) {
      expect(text).toContain(source.name);
      expect(text).toContain(new URL(source.url).host);
    }
    expect(text).toContain("local use only");
    expect(text).toContain("distributable: false");
  });

  it("builds again when the pack was built in an older format", async () => {
    writePack(SKY_PACK_FORMAT - 1);
    const f = fakes();
    expect(await ensureSkyPack(f.options)).toEqual({ state: "built" });
    expect(f.calls).toEqual([`fetch ${DEFAULT_RECIPE}`, "build"]);
    expect(f.lines.join("\n")).toContain("out of date");
  });

  it("builds again when the manifest records no format", async () => {
    writePack(undefined);
    const f = fakes();
    expect((await ensureSkyPack(f.options)).state).toBe("built");
  });

  it("leaves a current pack alone and says so", async () => {
    const dir = writePack(SKY_PACK_FORMAT);
    const f = fakes();
    expect(await ensureSkyPack(f.options)).toEqual({ state: "current" });
    expect(f.calls).toEqual([]);
    expect(f.lines.join("\n")).toContain(`format ${SKY_PACK_FORMAT}, current`);
    expect(f.lines.join("\n")).toContain(dir);
  });

  it("skips the step with --no-sky, whatever the store holds", async () => {
    const f = fakes();
    const result = await ensureSkyPack({ ...f.options, argv: ["--no-sky"] });
    expect(result).toEqual({ state: "skipped" });
    expect(f.calls).toEqual([]);
    expect(f.lines.join("\n")).toContain(NO_SKY_FLAG);
    expect(skyDisabled(["--grids", "all", NO_SKY_FLAG])).toBe(true);
    expect(skyDisabled(["--grids", "all"])).toBe(false);
  });

  it("warns on a failed fetch, naming the step and the command to retry, and does not reject", async () => {
    const f = fakes("fetch");
    const result = await ensureSkyPack(f.options);
    if (result.state !== "failed") {
      throw new Error(`expected a failed step, got ${result.state}`);
    }
    expect(result.step).toBe("fetch");
    expect(result.warning).toContain("warning: sky pack fetch failed");
    expect(result.warning).toContain("ENOTFOUND");
    expect(result.warning).toContain("`npm run sky -- build`");
    expect(f.calls).toEqual([`fetch ${DEFAULT_RECIPE}`]);
  });

  it("warns on a failed build, naming that step", async () => {
    const f = fakes("build");
    const result = await ensureSkyPack(f.options);
    expect(result).toMatchObject({ state: "failed", step: "build" });
    expect("warning" in result && result.warning).toContain(
      "sky pack build failed",
    );
  });

  it("refuses a store inside a worktree before it fetches anything", async () => {
    const f = fakes();
    const result = await ensureSkyPack({
      ...f.options,
      insideWorktree: () => true,
    });
    expect(result).toMatchObject({ state: "failed", step: "build" });
    expect("warning" in result && result.warning).toContain(
      "nothing was fetched",
    );
    expect(f.calls).toEqual([]);
  });

  it("ends setup with a line that says what happened", async () => {
    const failed = await ensureSkyPack(fakes("fetch").options);
    expect(setupSummary(failed)).toContain("1 warning");
    expect(setupSummary(failed)).toContain("sky pack's fetch");
    expect(setupSummary(failed)).toContain("`npm run sky -- build`");
    expect(setupSummary({ state: "built" })).toBe("setup finished.");
    expect(setupSummary({ state: "skipped" })).toBe("setup finished.");
  });
});

describe("setup's wiring and words", () => {
  const setup = readFileSync(
    new URL("../scripts/setup.mjs", import.meta.url),
    "utf8",
  );
  const readme = readFileSync(
    new URL("../packages/cesium/README.md", import.meta.url),
    "utf8",
  );

  it("runs the sky step after the other downloads, then prints its summary", () => {
    expect(setup.indexOf("ensureSkyPack(")).toBeGreaterThan(
      setup.indexOf("ensureDesignTiles("),
    );
    expect(setup).toContain("setupSummary(sky)");
  });

  it("names --no-sky in setup's usage line and in the README's Setup section", () => {
    expect(setup).toMatch(/^\/\/ Usage: npm run setup .*\[--no-sky\]$/m);
    expect(readme).toContain("npm run setup -- --no-sky");
  });
});
