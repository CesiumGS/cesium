// The classic script's own URL (scripts/build/classic.mjs, CS-363): read
// only from a real <script> element, so HTML that shadows
// `document.currentScript` (DOM clobbering) can't move the workers to
// another origin.
import { runInNewContext } from "node:vm";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import {
  NO_SCRIPT_URL,
  classicIntro,
  importMetaUrls,
} from "../scripts/build/classic.mjs";

/** Stand-ins for the DOM's element classes. */
class HTMLElement {}
class HTMLScriptElement extends HTMLElement {
  constructor(readonly src: string) {
    super();
  }
}
class HTMLImageElement extends HTMLElement {
  constructor(readonly src: string) {
    super();
  }
}
class HTMLInputElement extends HTMLElement {}
/** A form named `currentScript` with an input named `src`: `form.src` is the input. */
class HTMLFormElement extends HTMLElement {
  readonly src = new HTMLInputElement();
}

/** What the intro decides, given what `document.currentScript` returns. */
function intro(current: unknown, withDocument = true) {
  const context: Record<string, unknown> = { HTMLScriptElement };
  if (withDocument) {
    context.document = {
      currentScript: current,
      baseURI: "https://base.test/",
    };
  }
  return runInNewContext(
    `${classicIntro()}\n({ url: __cesiumNextScriptUrl, base: __cesiumNextAssetBase, read: __cesiumNextReadScriptUrl })`,
    context,
  ) as { url: string | undefined; base: string; read: () => string };
}

describe("the classic script's URL", () => {
  it("is the src of the <script> element running it", () => {
    const got = intro(
      new HTMLScriptElement("https://cdn.test/lib/cesium-next.js"),
    );
    expect(got.url).toBe("https://cdn.test/lib/cesium-next.js");
    expect(got.base).toBe(got.url);
    expect(got.read()).toBe(got.url);
  });

  it("ignores an image named currentScript", () => {
    const got = intro(new HTMLImageElement("https://evil.test/x"));
    expect(got.url).toBeUndefined();
    expect(got.base).toBe("cesium-next-unknown-script:/");
    expect(() => got.read()).toThrow(NO_SCRIPT_URL);
  });

  it("ignores a form named currentScript holding an input named src", () => {
    const got = intro(new HTMLFormElement());
    expect(got.url).toBeUndefined();
    expect(() => got.read()).toThrow(/Engine\.create\(\{ workerUrl \}\)/);
  });

  it("doesn't fall back to the page's base URL", () => {
    // No running script (an eval, a shadow root): unknown, not baseURI.
    expect(intro(null).url).toBeUndefined();
    expect(intro(null).base).not.toContain("base.test");
    expect(intro(undefined, false).url).toBeUndefined();
  });

  it("names assets against a base that loads nothing when unknown", () => {
    const { base } = intro(null);
    expect(new URL("assets/moon.jpg", base).href).toBe(
      "cesium-next-unknown-script:/assets/moon.jpg",
    );
  });
});

describe("import.meta.url in the classic build's modules", () => {
  it("finds it in code only, and marks the bases workers start from", () => {
    const code = [
      `import workerUrl from "./worker.ts?worker&url";`,
      `import moonUrl from "./moon.jpg?url";`,
      `const s = "import.meta.url"; // import.meta.url`,
      `const img = new URL(moonUrl, import.meta.url);`,
      `const w = new URL(workerUrl, import.meta.url);`,
      `const v = new Worker(new URL("__VITE_WORKER_ASSET__ab__", "" + import.meta.url));`,
      `/* import.meta.url */`,
    ].join("\n");
    const spans = importMetaUrls(parseAst(code));
    expect(spans.map((x) => [code.slice(x.start, x.end), x.worker])).toEqual([
      ["import.meta.url", false],
      ["import.meta.url", true],
      ["import.meta.url", true],
    ]);
    expect(code.slice(0, spans[0]!.start)).toContain("new URL(moonUrl, ");
  });
});
