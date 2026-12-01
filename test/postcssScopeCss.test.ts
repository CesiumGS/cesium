import { preprocessCSS, resolveConfig } from "vite";
import { describe, expect, it } from "vitest";
import {
  scopeCss,
  scopeSelector,
  scopeSelectorList,
} from "../scripts/build/postcssScopeCss.mjs";

const S = ".docs-root";

describe("scoping the handbook's styles to the Docs page", () => {
  it("puts the scope above every ordinary selector", () => {
    expect(scopeSelector(".shell", S)).toBe(".docs-root .shell");
    expect(scopeSelector("h1 + p", S)).toBe(".docs-root h1 + p");
    expect(scopeSelector('[id^="seam-"]:focus', S)).toBe(
      '.docs-root [id^="seam-"]:focus',
    );
  });

  it("makes html, body and :root the scope itself", () => {
    expect(scopeSelector("html", S)).toBe(":where(.docs-root)");
    expect(scopeSelector("body", S)).toBe(":where(.docs-root)");
    expect(scopeSelector(":root", S)).toBe(":where(.docs-root)");
    expect(scopeSelector("body .x", S)).toBe(":where(.docs-root) .x");
  });

  it("keeps an outer element's attribute outside the scope", () => {
    expect(scopeSelector('[data-theme="dark"] .bars', S)).toBe(
      '[data-theme="dark"] .docs-root .bars',
    );
    expect(scopeSelector('[data-_sk-color-scheme="dark"] .tg', S)).toBe(
      '[data-_sk-color-scheme="dark"] .docs-root .tg',
    );
    expect(scopeSelector('html[data-theme="dark"] .x', S)).toBe(
      '[data-theme="dark"] :where(.docs-root) .x',
    );
  });

  it("splits a list only at its own commas", () => {
    expect(scopeSelectorList(".a:is(.b, .c), .d", S)).toBe(
      ".docs-root .a:is(.b, .c), .docs-root .d",
    );
  });

  it("scopes the handbook's files, leaves other files and keyframes alone", async () => {
    const config = await resolveConfig(
      {
        configFile: false,
        logLevel: "silent",
        css: {
          postcss: {
            plugins: [scopeCss({ scope: S, include: /\/handbook\/src\// })],
          },
        },
      },
      "build",
    );
    const css =
      "html { margin: 0 } .a, .b { x: y } @keyframes k { from { x: 0 } to { x: 1 } } @media print { .c { x: y } }";
    const handbook = await preprocessCSS(css, "/r/handbook/src/h.css", config);
    expect(handbook.code).toContain(":where(.docs-root)");
    expect(handbook.code).toContain(".docs-root .a");
    expect(handbook.code).toContain(".docs-root .c");
    expect(handbook.code).toMatch(/from\s*{/);
    expect(handbook.code).not.toContain(".docs-root from");
    const other = await preprocessCSS(css, "/r/bench/suite/dyno.css", config);
    expect(other.code).not.toContain(".docs-root");
  });
});
