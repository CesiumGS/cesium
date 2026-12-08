// cargo-deny's policy for cesium-runtime's crates (CS-2005) stays what the
// item says, without needing Rust: one pinned version that CI installs, no MPL
// allowed in what ships, the one MPL exception naming a build tool, and the
// planted fixtures in place. `node cesium-runtime/scripts/deny.mjs --fixtures`
// is the check that runs cargo-deny on them (CI's `runtime` job).
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "..");
const runtime = join(repo, "cesium-runtime");
const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");

/** The strings in a TOML array `key = [ … ]`, read as plain text. */
function arrayOf(toml: string, key: string): string[] {
  const match = new RegExp(`^${key} = \\[([^\\]]*)\\]`, "m").exec(toml);
  return [...(match?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

describe("cesium-runtime's cargo-deny policy (CS-2005)", () => {
  const workspace = read(runtime, "deny.toml");
  const cbindgen = read(runtime, "tools", "cbindgen", "deny.toml");
  const script = read(runtime, "scripts", "deny.mjs");
  const ci = read(repo, ".github", "workflows", "ci.yml");

  it("pins one exact cargo-deny version, and CI installs that one", () => {
    expect(script).toMatch(/DENY_VERSION = "\d+\.\d+\.\d+"/);
    expect(ci).toContain(
      'cargo install --locked "cargo-deny@$(node scripts/deny.mjs --version)"',
    );
    expect(ci).toContain("node cesium-runtime/scripts/deny.mjs --fixtures");
    expect(ci).toContain("run: node cesium-runtime/scripts/deny.mjs\n");
  });

  it("allows no MPL license in what ships, links or is vendored", () => {
    expect(arrayOf(workspace, "allow").length).toBeGreaterThan(0);
    for (const license of arrayOf(workspace, "allow")) {
      expect(license).not.toMatch(/MPL|GPL|SSPL/i);
    }
    expect(workspace).toMatch(/^exceptions = \[\]/m);
  });

  it("lets only the cbindgen build tool be MPL, in its own policy", () => {
    for (const license of arrayOf(cbindgen, "allow")) {
      expect(license).not.toMatch(/MPL|GPL|SSPL/i);
    }
    const exceptions = [...cbindgen.matchAll(/\{ crate = "([^"]+)", allow/g)];
    expect(exceptions.map((m) => m[1])).toEqual(["cbindgen"]);
  });

  it("checks advisories, banned crates and sources strictly", () => {
    for (const policy of [workspace, cbindgen]) {
      expect(policy).toContain(
        'db-urls = ["https://github.com/rustsec/advisory-db"]',
      );
      expect(policy).toMatch(/^unknown-registry = "deny"/m);
      expect(policy).toMatch(/^unknown-git = "deny"/m);
      expect(policy).toMatch(/^ignore = \[\]/m);
      // Anywhere in the tree, not cargo-deny's default "workspace" scope.
      expect(policy).toMatch(/^unmaintained = "all"/m);
      expect(policy).toMatch(/^unsound = "all"/m);
      expect(policy).toMatch(/^yanked = "deny"/m);
    }
  });

  it("keeps the planted fixtures the self-test needs", () => {
    const fixtures = join(runtime, "deny-fixtures");
    expect(
      read(fixtures, "advisory-db", "crates", "adler2", "RUSTSEC-2099-0001.md"),
    ).toContain('package = "adler2"');
    const unsound = read(
      fixtures,
      "unsound-advisory-db",
      "crates",
      "adler2",
      "RUSTSEC-2099-0002.md",
    );
    expect(unsound).toContain('package = "adler2"');
    expect(unsound).toContain('informational = "unsound"');
    expect(read(fixtures, "mpl-crate", "mpl-lib", "Cargo.toml")).toContain(
      'license = "MPL-2.0"',
    );
    expect(existsSync(join(fixtures, "mpl-crate", "Cargo.lock"))).toBe(true);
  });
});
