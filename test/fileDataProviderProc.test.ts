// FileDataProvider on Linux reads where an open file is from /proc (CS-808),
// with nothing mocked: the descriptor's path decides, and no path is
// resolved again after the open. Runs on Linux only (CI's platform); on
// macOS and Windows test/fileDataProviderSwap.test.ts covers the fallback.
import {
  existsSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DataResourceError,
  FileDataProvider,
} from "../packages/core/src/io/dataResources.ts";

const linux = process.platform === "linux";

describe("FileDataProvider through Linux's /proc", () => {
  let dir: string;
  let outside: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cesium-proc-"));
    outside = mkdtempSync(join(tmpdir(), "cesium-proc-out-"));
    writeFileSync(join(dir, "f.txt"), "inside");
    writeFileSync(join(outside, "secret.txt"), "outside");
    symlinkSync(join(dir, "f.txt"), join(dir, "in.txt"));
    symlinkSync(join(outside, "secret.txt"), join(dir, "out.txt"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it.runIf(linux)("has /proc/self/fd to read", () => {
    expect(existsSync("/proc/self/fd")).toBe(true);
  });

  it.runIf(linux)(
    "reads a file, and one by a link inside, where /proc places them",
    async () => {
      const provider = new FileDataProvider(dir);
      for (const name of ["f.txt", "in.txt"]) {
        const bytes = await provider.read(name);
        expect(new TextDecoder().decode(bytes)).toBe("inside");
      }
    },
  );

  it.runIf(linux)("refuses a link that leaves the directory", async () => {
    const error = await new FileDataProvider(dir)
      .read("out.txt")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataResourceError);
    expect((error as Error).message).toMatch(/leaves the provider's directory/);
  });
});
