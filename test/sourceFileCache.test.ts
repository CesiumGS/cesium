// The parse and read-once helpers the scanning tests share (CS-1615).
import { describe, expect, it } from "vitest";
import { once, parseOnce } from "./sourceFileCache.ts";

describe("parseOnce", () => {
  it("parses a file name and text once, and hands out the same tree", () => {
    const first = parseOnce("packages/x/src/a.ts", "export const a = 1;\n");
    const second = parseOnce("packages/x/src/a.ts", "export const a = 1;\n");
    expect(second).toBe(first);
    expect(first.statements).toHaveLength(1);
    // Parents are set, so a walk can use them.
    expect(first.statements[0]!.parent).toBe(first);
  });

  it("parses changed text again: a planted edit is never a stale tree", () => {
    const before = parseOnce("packages/x/src/b.ts", "export const b = 1;\n");
    const planted = parseOnce(
      "packages/x/src/b.ts",
      "export const b = 1;\nexport const c = 2;\n",
    );
    expect(planted).not.toBe(before);
    expect(planted.statements).toHaveLength(2);
    // The original text still has its own tree.
    expect(parseOnce("packages/x/src/b.ts", "export const b = 1;\n")).toBe(
      before,
    );
  });

  it("keeps a tree for each file name", () => {
    const text = "export const d = 1;\n";
    expect(parseOnce("packages/x/src/d.ts", text)).not.toBe(
      parseOnce("packages/y/src/d.ts", text),
    );
  });
});

describe("once", () => {
  it("reads on the first call only, and hands out that result after", () => {
    let reads = 0;
    const read = once(() => ({ n: ++reads }));
    expect(reads).toBe(0);
    const first = read();
    expect(read()).toBe(first);
    expect(reads).toBe(1);
  });

  it("keeps a result that is undefined or falsy", () => {
    let reads = 0;
    const read = once(() => {
      reads++;
      return 0;
    });
    expect(read()).toBe(0);
    expect(read()).toBe(0);
    expect(reads).toBe(1);
  });
});
