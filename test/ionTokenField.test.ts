// Dyno's ion token field (CS-1447): a text input masked with CSS, never a
// password field, so the browser's password manager never offers to save the
// token. Markup and CSS checks only: no token is rendered or typed here.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Root } from "@stratakit/mui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** The settings popover's markup, with `CSS.supports` set as given. */
async function render(supportsTextSecurity: boolean | undefined) {
  if (supportsTextSecurity !== undefined) {
    Object.defineProperty(globalThis, "CSS", {
      value: { supports: () => supportsTextSecurity },
      configurable: true,
    });
  }
  const { TokenSettings } = await import("../bench/suite/IonTokenSettings.tsx");
  return renderToStaticMarkup(
    createElement(
      Root,
      { colorScheme: "light" },
      createElement(TokenSettings, { onDone: () => {} }),
    ),
  );
}

/** The token field's `<input>` tag (the one that has a mask). */
const field = (html: string) => {
  const tag = /<input\b[^>]*data-masked[^>]*>/i.exec(html);
  expect(tag).not.toBeNull();
  return tag![0];
};

describe("Dyno's ion token field", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).CSS;
  });

  it("is a text input, never a password field, with autofill off", async () => {
    const html = await render(undefined);
    expect(html).not.toMatch(/type="password"/i);
    expect(html).not.toMatch(/<form/i);
    const input = field(html);
    expect(input).toMatch(/type="text"/i);
    expect(input).toMatch(/autocomplete="off"/i);
    expect(input).toMatch(/spellcheck="false"/i);
    expect(input).toMatch(/autocapitalize="off"/i);
  });

  it("is masked with -webkit-text-security where the browser has it", async () => {
    expect(field(await render(true))).toMatch(/data-masked="text-security"/i);
  });

  it("falls back to transparent text where it doesn't", async () => {
    expect(field(await render(false))).toMatch(/data-masked="transparent"/i);
  });

  it("is masked by dyno.css both ways, scoped to the popover", () => {
    const css = read("../bench/suite/dyno.css");
    expect(css).toMatch(
      /\.token-popover input\[data-masked="text-security"\]\s*\{\s*-webkit-text-security: disc;/,
    );
    expect(css).toMatch(
      /\.token-popover input\[data-masked="transparent"\]\s*\{\s*color: transparent;/,
    );
  });

  it("never sets its type from the show toggle", () => {
    expect(read("../bench/suite/IonTokenSettings.tsx")).not.toMatch(
      /type=\{[^}]*password/,
    );
  });
});
