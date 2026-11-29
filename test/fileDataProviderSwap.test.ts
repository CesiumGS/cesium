// FileDataProvider checks where a file really is after opening it (CS-808):
// a link swapped in a folder above, between the realpath and the open,
// would put the open elsewhere. The swaps are simulated through a mocked
// node:fs/promises: the second realpath of the name answers another path;
// Linux's /proc answers where the descriptor is; a stat fails, naming its
// path; inode numbers differ only past 2^53.
import {
  linkSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const swap = vi.hoisted(() => ({
  outside: "",
  armed: false,
  calls: 0,
  /** What /proc/self/fd/<n> reads as, when set (Linux's answer). */
  proc: undefined as string | undefined,
  /** A path stat fails with EACCES, naming it, when set. */
  statFails: false,
  /** Inode numbers past 2^53 that differ by one: the file's and the open's. */
  bigInodes: false,
}));

vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    default: fs,
    realpath: async (path: string) => {
      const real = await fs.realpath(path);
      // The name's second realpath, after the open: elsewhere now.
      if (swap.armed && path.endsWith("f.txt") && ++swap.calls === 2) {
        return fs.realpath(swap.outside);
      }
      return real;
    },
    // /proc answers only when a test asks for that branch: else it is
    // missing, as on macOS and Windows, so the fallback (the second
    // resolve and the inode compare) runs on every platform, Linux's CI
    // included. test/fileDataProviderProc.test.ts reads the real /proc.
    readlink: async (path: string) => {
      if (path.startsWith("/proc/self/fd/")) {
        if (swap.proc !== undefined) {
          return swap.proc;
        }
        throw Object.assign(
          new Error(`ENOENT: no such file or directory, readlink '${path}'`),
          { code: "ENOENT" },
        );
      }
      return fs.readlink(path);
    },
    stat: async (path: string, options?: { bigint?: boolean }) => {
      if (swap.statFails) {
        throw Object.assign(
          new Error(`EACCES: permission denied, stat '${path}'`),
          { code: "EACCES" },
        );
      }
      const stats = await fs.stat(path, options as { bigint: true });
      return swap.bigInodes ? inodeAt(stats, 0n, options) : stats;
    },
    open: async (path: string, flags: number) => {
      const handle = await fs.open(path, flags);
      if (!swap.bigInodes) {
        return handle;
      }
      return new Proxy(handle, {
        get(target, key) {
          if (key === "stat") {
            return async (options?: { bigint?: boolean }) =>
              inodeAt(
                await target.stat(options as { bigint: true }),
                1n,
                options,
              );
          }
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  };
});

/**
 * `stats` with its inode at 2^53 + `offset`: as BigInt when asked for,
 * else as a number, where 2^53 and 2^53 + 1 are the same.
 */
function inodeAt(
  stats: object,
  offset: bigint,
  options?: { bigint?: boolean },
): object {
  const ino = 2n ** 53n + offset;
  return new Proxy(stats, {
    get(target, key) {
      if (key === "ino") {
        return options?.bigint ? ino : Number(ino);
      }
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

const { DataResourceError, FileDataProvider } =
  await import("../packages/core/src/io/dataResources.ts");

describe("FileDataProvider after the open", () => {
  let dir: string;
  let outside: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cesium-swap-"));
    outside = mkdtempSync(join(tmpdir(), "cesium-swap-out-"));
    writeFileSync(join(dir, "f.txt"), "inside");
    writeFileSync(join(dir, "other.txt"), "another file inside");
    // The same file, by a hard link outside: one inode, two places.
    linkSync(join(dir, "f.txt"), join(outside, "same.txt"));
    swap.calls = 0;
    swap.armed = false;
    swap.proc = undefined;
    swap.statFails = false;
    swap.bigInodes = false;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("reads a file whose place didn't change", async () => {
    const bytes = await new FileDataProvider(dir).read("f.txt");
    expect(new TextDecoder().decode(bytes)).toBe("inside");
  });

  it.each([
    ["outside the directory (the same file, by a hard link)", "outside"],
    ["to another file inside it", "inside"],
  ])(
    "refuses a file whose place changed between the check and the open: %s",
    async (_, where) => {
      swap.outside =
        where === "outside"
          ? join(outside, "same.txt")
          : join(dir, "other.txt");
      swap.armed = true;
      const error = await new FileDataProvider(dir)
        .read("f.txt")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DataResourceError);
      expect((error as Error).message).toMatch(
        /leaves the provider's directory/,
      );
      expect(swap.calls).toBe(2);
    },
  );

  it("refuses an open file the system places outside the directory (Linux's /proc)", async () => {
    swap.proc = realpathSync(join(outside, "same.txt"));
    await expect(new FileDataProvider(dir).read("f.txt")).rejects.toThrow(
      /leaves the provider's directory/,
    );
    // And takes one it places inside, with no second path check.
    swap.proc = realpathSync(join(dir, "f.txt"));
    swap.armed = true;
    swap.outside = join(outside, "same.txt");
    const bytes = await new FileDataProvider(dir).read("f.txt");
    expect(new TextDecoder().decode(bytes)).toBe("inside");
  });

  it("names only the resource when the check after the open fails", async () => {
    swap.statFails = true;
    const error = (await new FileDataProvider(dir)
      .read("f.txt")
      .catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(DataResourceError);
    expect(error.message).toBe("f.txt could not be opened (EACCES)");
    expect(error.message).not.toContain(dir);
  });

  it("compares inode numbers exactly, past 2^53", async () => {
    swap.bigInodes = true;
    await expect(new FileDataProvider(dir).read("f.txt")).rejects.toThrow(
      /leaves the provider's directory/,
    );
  });
});
