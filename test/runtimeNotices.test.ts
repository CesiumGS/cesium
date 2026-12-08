// The runtime's third-party notices (CS-1958): the pure parts of
// cesium-runtime/scripts/notices.mjs on fixtures, and the committed notices
// file against Cargo.lock and the license files 2.0 ships. The script's
// `--check` itself, which needs Cargo and the pinned toolchain, runs in
// `npm run runtime:check` and in CI.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  linkedCrates,
  missingNotices,
  namedCrates,
  noticeFiles,
  parseStdCopyright,
  render,
  TITLE,
  type Metadata,
} from "../cesium-runtime/scripts/notices.mjs";
import { LICENSES, NOTICES, withBlock } from "../scripts/runtimeNotices.mjs";

const pkg = (
  name: string,
  opts: { source?: string | null; procMacro?: boolean } = {},
) => ({
  id: `${name}@1.0.0`,
  name,
  version: "1.0.0",
  source: opts.source === undefined ? "registry+x" : opts.source,
  license: "MIT",
  repository: `https://example.test/${name}`,
  manifest_path: `/reg/${name}-1.0.0/Cargo.toml`,
  targets: [{ kind: [opts.procMacro ? "proc-macro" : "lib"] }],
});

/** root -> a (normal) -> b (normal); root -> bd (build); root -> pm (proc-macro); root -> dv (dev). */
const metadata: Metadata = {
  packages: [
    pkg("root", { source: null }),
    pkg("a"),
    pkg("b"),
    pkg("bd"),
    pkg("pm", { procMacro: true }),
    pkg("dv"),
  ],
  resolve: {
    nodes: [
      {
        id: "root@1.0.0",
        deps: [
          { pkg: "a@1.0.0", dep_kinds: [{ kind: null }] },
          { pkg: "bd@1.0.0", dep_kinds: [{ kind: "build" }] },
          { pkg: "pm@1.0.0", dep_kinds: [{ kind: null }] },
          { pkg: "dv@1.0.0", dep_kinds: [{ kind: "dev" }] },
        ],
      },
      {
        id: "a@1.0.0",
        deps: [{ pkg: "b@1.0.0", dep_kinds: [{ kind: null }] }],
      },
      { id: "b@1.0.0", deps: [] },
      { id: "bd@1.0.0", deps: [] },
      { id: "pm@1.0.0", deps: [] },
      { id: "dv@1.0.0", deps: [] },
    ],
  },
};

describe("which crates are linked", () => {
  it("takes normal dependencies, transitively, and nothing that runs only at build time", () => {
    expect(
      linkedCrates(metadata, "root")
        .map((c) => c.name)
        .sort(),
    ).toEqual(["a", "b"]);
  });

  it("leaves the workspace's own crates out", () => {
    expect(linkedCrates(metadata, "root").map((c) => c.name)).not.toContain(
      "root",
    );
  });
});

describe("a linked crate with no notice", () => {
  const document = (names: string[]) =>
    `${TITLE}\n\n## Crates\n\n${names.map((n) => `### ${n}\n\nLicense: MIT`).join("\n\n")}\n\n## License texts\n`;
  const linked = [
    { name: "a", version: "1.0.0" },
    { name: "b", version: "2.1.0" },
  ];

  it("passes when every linked crate is named", () => {
    expect(missingNotices(linked, document(["a 1.0.0", "b 2.1.0"]))).toEqual(
      [],
    );
  });

  it("fails, naming it, when one is missing", () => {
    expect(missingNotices(linked, document(["a 1.0.0"]))).toEqual(["b-2.1.0"]);
  });

  it("fails when only another version of it is named", () => {
    expect(missingNotices(linked, document(["a 1.0.0", "b 2.0.0"]))).toEqual([
      "b-2.1.0",
    ]);
  });
});

describe("the notice files of a crate", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads license, copying and notice files, and no other file", () => {
    const dir = mkdtempSync(join(tmpdir(), "notices-"));
    dirs.push(dir);
    writeFileSync(join(dir, "LICENSE-MIT"), "mit text");
    writeFileSync(join(dir, "LICENSE.APACHE"), "apache text");
    writeFileSync(join(dir, "README.md"), "readme");
    mkdirSync(join(dir, "LICENSES"));
    expect(noticeFiles(dir).map((n) => n.file)).toEqual([
      "LICENSE-MIT",
      "LICENSE.APACHE",
    ]);
  });

  it("finds none in a crate that ships no license file", () => {
    const dir = mkdtempSync(join(tmpdir(), "notices-"));
    dirs.push(dir);
    writeFileSync(join(dir, "README.md"), "readme");
    expect(noticeFiles(dir)).toEqual([]);
  });
});

describe("the toolchain's COPYRIGHT-library.html", () => {
  const html = `<h3>📦 dlmalloc-0.2.14</h3>
<p><b>URL:</b> <a href="https://crates.io/crates/dlmalloc/0.2.14">x</a></p>
<p><b>License:</b> MIT/Apache-2.0</p>
<details><summary><code>LICENSE-MIT</code></summary><pre>
the &#34;Software&#34; &#60;x&#62;
</pre></details>`;

  it("gives a crate's name, version, license and unescaped notices", () => {
    expect(parseStdCopyright(html)).toEqual([
      {
        name: "dlmalloc",
        version: "0.2.14",
        license: "MIT/Apache-2.0",
        url: "https://crates.io/crates/dlmalloc/0.2.14",
        notices: [{ file: "LICENSE-MIT", text: '\nthe "Software" <x>\n' }],
      },
    ]);
  });
});

describe("the notices document", () => {
  const entry = (name: string, text: string) => ({
    name,
    version: "1.0.0",
    license: "MIT",
    notices: [{ file: "LICENSE", text }],
  });

  it("names every entry, and carries a shared license text once", () => {
    const text = render({
      artifacts: [{ name: "m.wasm", crates: ["a-1.0.0", "b-1.0.0"] }],
      entries: [entry("a", "Same  text\n"), entry("b", "Same text")],
    });
    expect([...namedCrates(text)].sort()).toEqual(["a-1.0.0", "b-1.0.0"]);
    expect(text.match(/Same\s+text/g)).toHaveLength(1);
  });
});

describe("the committed notices", () => {
  const notices = readFileSync(NOTICES, "utf8");
  const lock = readFileSync(
    join(import.meta.dirname, "..", "cesium-runtime", "Cargo.lock"),
    "utf8",
  );
  const locked = new Set(
    [
      ...lock.matchAll(/^name = "([^"]+)"\nversion = "([^"]+)"\nsource = /gm),
    ].map((m) => `${m[1]}-${m[2]}`),
  );

  it("name the crates the issue called out: pxfm, naga, miniz_oxide and Rust's own", () => {
    const named = namedCrates(notices);
    for (const id of [/^pxfm-/, /^naga-/, /^miniz_oxide-/, /^rust-std-/]) {
      expect([...named].some((n) => id.test(n))).toBe(true);
    }
  });

  it("name only crates Cargo.lock pins, or the toolchain's", () => {
    const stale = [...namedCrates(notices)].filter(
      (n) =>
        !locked.has(n) &&
        !n.startsWith("rust-std-") &&
        !/^(dlmalloc|hashbrown|libc|cfg-if|memchr|rustc-demangle|gimli|windows-sys|windows-link)-/.test(
          n,
        ),
    );
    expect(stale).toEqual([]);
  });

  it("are in each license file 2.0 ships, as the script writes them", () => {
    for (const file of LICENSES) {
      const text = readFileSync(file, "utf8");
      expect(withBlock(text, notices) === text, file).toBe(true);
    }
  });

  it("ship with the module", () => {
    const manifest = JSON.parse(
      readFileSync(
        join(
          import.meta.dirname,
          "..",
          "cesium-runtime",
          "wasm",
          "package.json",
        ),
        "utf8",
      ),
    ) as { files: string[] };
    expect(manifest.files).toContain("THIRD-PARTY-NOTICES.md");
  });
});
