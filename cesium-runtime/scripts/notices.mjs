// Third-party notices for the code linked into the runtime's shipped
// artifacts (CS-1958): the two WebAssembly modules (`cesium_runtime.wasm`,
// `cesium_shader.wasm`) and the C library (`libcesium_runtime.a`).
//
//   node cesium-runtime/scripts/notices.mjs           # write wasm/THIRD-PARTY-NOTICES.md
//   node cesium-runtime/scripts/notices.mjs --check   # fail unless it is what the lockfile and toolchain give
//
// The crate lists come from `cargo metadata --offline --locked`, one per
// artifact, filtered to the artifact's target and to normal dependencies
// (build, dev and proc-macro crates run at build time and aren't linked). A
// crate's notice is its own license files, read from its source in Cargo's
// registry; a linked crate with none stops the script, and so the check.
// Rust's standard library (std, core, alloc, compiler_builtins) is linked
// into every artifact: its notices come from the pinned toolchain's
// `share/doc/rust` (COPYRIGHT-library.html and licenses/), the files the
// rust-lang/rust repository's library/COPYRIGHT.html and LICENSE-* generate.
//
// `--check` needs Cargo's registry and the pinned toolchain, as `build.mjs
// --check` does. Nothing here reads a file outside this folder, Cargo's home
// or the toolchain; the copy in `@cesium/core`'s LICENSE.md is kept by
// 2.0's `scripts/runtimeNotices.mjs`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const NOTICES_FILE = join(workspace, "wasm", "THIRD-PARTY-NOTICES.md");

/**
 * The shipped artifacts: the crate each is built from and the targets it is
 * built for. The C library is a static library for native hosts, so its list
 * is the union over the desktop targets we build it for. These must follow
 * the targets the C library is built for (crates/c/Cargo.toml).
 */
export const ARTIFACTS = [
  {
    name: "cesium_runtime.wasm",
    crate: "cesium-runtime-wasm",
    targets: ["wasm32-unknown-unknown"],
  },
  {
    name: "cesium_shader.wasm",
    crate: "cesium-shader",
    targets: ["wasm32-unknown-unknown"],
  },
  {
    name: "libcesium_runtime.a (the C library)",
    crate: "cesium-runtime-c",
    targets: [
      "aarch64-apple-darwin",
      "x86_64-apple-darwin",
      "x86_64-unknown-linux-gnu",
      "aarch64-unknown-linux-gnu",
      "x86_64-pc-windows-msvc",
      "aarch64-pc-windows-msvc",
    ],
  },
];

/**
 * Crates the standard library vendors, which its build links into our
 * artifacts: dlmalloc (the WebAssembly allocator) and hashbrown (its hash
 * maps) on every target; libc, cfg-if, memchr, rustc-demangle and gimli for
 * the native targets' unwinding, backtraces and system calls; windows-sys and
 * windows-link (which windows-sys builds on) for the two Windows targets.
 * Their notices are read from the toolchain's COPYRIGHT-library.html, the
 * highest version of each it lists. A name missing there fails the check.
 *
 * How the list is derived: by hand, from the toolchain's
 * COPYRIGHT-library.html (std's own dependency set) and the targets we build:
 * wasm32-unknown-unknown (dlmalloc, hashbrown) and the six desktop targets
 * (libc on Apple and Linux, windows-sys and windows-link on Windows, gimli,
 * memchr, rustc-demangle and cfg-if for backtraces). The html has no
 * addr2line, object or miniz_oxide (std's backtrace support uses gimli
 * directly); unwinding, hermit-abi, r-efi, wasip* and fortanix-sgx-abi (MPL-2.0)
 * serve targets we don't build. The list can't be checked against std's
 * Cargo.lock without the `rust-src` component, which the pinned minimal
 * toolchain doesn't install: when a toolchain bump or a new target changes
 * what std links, re-derive it from the html.
 */
export const STD_VENDORED = [
  "dlmalloc",
  "hashbrown",
  "libc",
  "cfg-if",
  "memchr",
  "rustc-demangle",
  "gimli",
  "windows-sys",
  "windows-link",
];

const LICENSE_FILE = /^(?:licen[cs]e|copying|unlicense|notice)/i;

function fail(message) {
  console.error(`cesium-runtime notices: ${message}`);
  process.exit(1);
}

/**
 * The third-party crates linked into `rootName` for one target, from
 * `cargo metadata --filter-platform <target>`'s output: normal-dependency
 * edges only, proc-macro crates left out, workspace crates (our own) left
 * out. Each is `{ name, version, license, repository, dir }`.
 */
export function linkedCrates(metadata, rootName) {
  const byId = new Map(metadata.packages.map((p) => [p.id, p]));
  const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
  const root = metadata.packages.find(
    (p) => p.name === rootName && p.source === null,
  );
  if (!root) {
    throw new Error(`the workspace has no crate ${rootName}`);
  }
  const seen = new Set();
  const stack = [root.id];
  while (stack.length > 0) {
    const id = stack.pop();
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      const normal = dep.dep_kinds.some((k) => k.kind === null);
      const pkg = byId.get(dep.pkg);
      const procMacro = pkg.targets.some((t) => t.kind.includes("proc-macro"));
      if (normal && !procMacro) {
        stack.push(dep.pkg);
      }
    }
  }
  return [...seen]
    .map((id) => byId.get(id))
    .filter((p) => p.source !== null)
    .map((p) => ({
      name: p.name,
      version: p.version,
      license: p.license ?? (p.license_file ? `see ${p.license_file}` : null),
      repository: p.repository ?? null,
      dir: dirname(p.manifest_path),
    }));
}

/** The license files in a crate's source folder: `[{ file, text }]`. */
export function noticeFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && LICENSE_FILE.test(e.name))
    .map((e) => e.name)
    .sort()
    .map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
}

/** Text with trailing space trimmed from each line and no blank end. */
function tidy(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
}

function unescapeHtml(text) {
  return text
    .replace(/&#(\d+);/g, (...m) => String.fromCodePoint(Number(m[1])))
    .replace(/&#x([0-9a-f]+);/gi, (...m) => String.fromCodePoint(parseInt(m[1], 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/**
 * The out-of-tree crates in the toolchain's COPYRIGHT-library.html:
 * `{ name, version, license, url, notices: [{ file, text }] }`.
 */
export function parseStdCopyright(html) {
  const out = [];
  const blocks = html.split("<h3>📦 ").slice(1);
  for (const block of blocks) {
    const id = /^([^<]+)<\/h3>/.exec(block)?.[1];
    if (!id) {
      continue;
    }
    const at = id.lastIndexOf("-");
    const license = /<b>License:<\/b>\s*([^<]*)/.exec(block)?.[1] ?? "";
    const url = /<b>URL:<\/b>\s*<a href="([^"]*)"/.exec(block)?.[1] ?? "";
    const notices = [];
    const re =
      /<summary><code>([^<]+)<\/code><\/summary>\s*<pre>([\s\S]*?)<\/pre>/g;
    for (const m of block.matchAll(re)) {
      notices.push({ file: unescapeHtml(m[1]), text: unescapeHtml(m[2]) });
    }
    out.push({
      name: id.slice(0, at),
      version: id.slice(at + 1),
      license: unescapeHtml(license).trim(),
      url,
      notices,
    });
  }
  return out;
}

function versionKey(v) {
  return v
    .split(/[.+-]/)
    .map((p) => (/^\d+$/.test(p) ? p.padStart(8, "0") : p))
    .join(".");
}

/**
 * Entries for the Rust standard library: the in-tree crates (from the
 * toolchain's licenses folder) and the vendored ones `names` lists (from its
 * COPYRIGHT-library.html). Throws on a name the toolchain doesn't list.
 */
export function stdEntries({ rustVersion, licenses, copyrightHtml, names }) {
  const entries = [
    {
      name: "rust-std",
      version: rustVersion,
      license: "MIT OR Apache-2.0",
      source: "https://github.com/rust-lang/rust (library/)",
      copyright: "The Rust Project Developers (see https://thanks.rust-lang.org)",
      note:
        "The Rust standard library (std, core, alloc, compiler_builtins), linked into every artifact. core's Unicode tables (library/core/src/unicode) are under Unicode-3.0, and compiler_builtins' files derived from LLVM's compiler-rt are under Apache-2.0 WITH LLVM-exception. The texts are the toolchain's own (share/doc/rust/licenses/), the files its COPYRIGHT-library.html names; the MIT text carries the copyright holder that file gives.",
      notices: [
        {
          file: "MIT",
          text: licenses.mit.replace(
            "Copyright (c) <year> <copyright holders>",
            "Copyright (c) The Rust Project Developers (see https://thanks.rust-lang.org)",
          ),
        },
        { file: "Apache-2.0", text: licenses.apache },
        { file: "Unicode-3.0 (core's Unicode tables)", text: licenses.unicode },
        {
          file: "LLVM-exception (compiler_builtins' compiler-rt files)",
          text: licenses.llvmException,
        },
      ],
    },
  ];
  const listed = parseStdCopyright(copyrightHtml);
  for (const name of names) {
    const found = listed
      .filter((c) => c.name === name)
      .sort((a, b) => versionKey(a.version).localeCompare(versionKey(b.version)))
      .at(-1);
    if (!found || found.notices.length === 0) {
      throw new Error(
        `the toolchain's COPYRIGHT-library.html has no notice for ${name}`,
      );
    }
    entries.push({
      name: found.name,
      version: found.version,
      license: found.license,
      source: found.url,
      note: `Vendored by the Rust standard library; the notice is the toolchain's (${rustVersion}).`,
      notices: found.notices,
    });
  }
  return entries;
}

export const TITLE = "# Third-party notices for the Cesium runtime";

/** A text's identity for dedupe: its words, ignoring layout and case of space. */
const normalize = (text) => text.replace(/\s+/g, " ").trim();

const sha = (text) => createHash("sha256").update(text).digest("hex");

/**
 * The notices document. `artifacts` is `[{ name, crates: [name-version…] }]`,
 * `entries` is `[{ name, version, license, source?, repository?, note?,
 * copyright?, notices: [{ file, text }] }]`. Identical license texts (the
 * Apache License, mostly) appear once, in a closing section.
 */
export function render({ artifacts, entries }) {
  const texts = new Map();
  const textId = (text) => {
    const key = sha(normalize(text));
    if (!texts.has(key)) {
      texts.set(key, { id: texts.size + 1, text: tidy(text) });
    }
    return texts.get(key).id;
  };
  const sorted = [...entries].sort(
    (a, b) =>
      a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const out = [];
  out.push(
    "The Cesium runtime's WebAssembly modules (`cesium_runtime.wasm`, `cesium_shader.wasm`) and its C library link the third-party Rust code below. Rust's standard library and the crates it vendors are listed under every artifact; some of those crates are linked only on native targets (libc, gimli, memchr, rustc-demangle and the Windows crates). This file is generated by `cesium-runtime/scripts/notices.mjs` from `Cargo.lock` (`cargo metadata --offline --locked`, normal dependencies, per artifact and target) and the pinned toolchain; `node cesium-runtime/scripts/notices.mjs --check` fails when a linked crate has no notice here. Do not edit it.",
  );
  out.push("## Linked into each artifact");
  for (const a of artifacts) {
    out.push(`**${a.name}**: ${a.crates.join(", ")}`);
  }
  out.push("## Crates");
  for (const e of sorted) {
    const lines = [`### ${e.name} ${e.version}`, ""];
    lines.push(`License: ${e.license}`);
    if (e.copyright) {
      lines.push("", `Copyright: ${e.copyright}`);
    }
    const url = e.repository ?? e.source;
    if (url) {
      lines.push("", `Source: ${url}`);
    }
    if (e.note) {
      lines.push("", e.note);
    }
    lines.push("", "Notice files:");
    lines.push("");
    for (const n of e.notices) {
      lines.push(`- ${n.file}: license text ${textId(n.text)}`);
    }
    out.push(lines.join("\n"));
  }
  out.push("## License texts");
  for (const { id, text } of [...texts.values()].sort((a, b) => a.id - b.id)) {
    out.push(
      [
        `### License text ${id}`,
        "",
        "````text",
        text,
        "````",
      ].join("\n"),
    );
  }
  return `${out.join("\n\n")}\n`;
}

/** Crates (`name-version`) in `notices` that a document names under "Crates". */
export function namedCrates(document) {
  const section = document.split("\n## Crates\n")[1]?.split("\n## ")[0] ?? "";
  return new Set(
    [...section.matchAll(/^### (\S+) (\S+)$/gm)].map((m) => `${m[1]}-${m[2]}`),
  );
}

/**
 * What a document lacks: a linked crate it doesn't name with a license
 * notice, as `name-version`. `linked` is `[{ name, version }]`.
 */
export function missingNotices(linked, document) {
  const named = namedCrates(document);
  return linked
    .map((c) => `${c.name}-${c.version}`)
    .filter((id) => !named.has(id));
}

// The rest runs only as a command.
function metadataFor(target) {
  const text = execFileSync(
    "cargo",
    [
      "metadata",
      "--offline",
      "--locked",
      "--format-version",
      "1",
      "--filter-platform",
      target,
    ],
    { cwd: workspace, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(text.toString("utf8"));
}

function collect() {
  const metadataByTarget = new Map();
  const artifacts = [];
  const crates = new Map();
  for (const artifact of ARTIFACTS) {
    const names = new Set();
    for (const target of artifact.targets) {
      if (!metadataByTarget.has(target)) {
        metadataByTarget.set(target, metadataFor(target));
      }
      for (const c of linkedCrates(metadataByTarget.get(target), artifact.crate)) {
        names.add(`${c.name}-${c.version}`);
        crates.set(`${c.name}-${c.version}`, c);
      }
    }
    artifacts.push({
      name: artifact.name,
      crates: [...names].sort(),
      source: artifact.crate,
    });
  }
  const linkedStd = [];
  const entries = [];
  const unlicensed = [];
  for (const c of crates.values()) {
    const notices = noticeFiles(c.dir);
    if (notices.length === 0 || !c.license) {
      unlicensed.push(`${c.name}-${c.version}`);
      continue;
    }
    entries.push({
      name: c.name,
      version: c.version,
      license: c.license,
      repository: c.repository,
      notices,
    });
  }
  if (unlicensed.length > 0) {
    fail(
      `no notice for the linked crate(s) ${unlicensed.sort().join(", ")}: no license files in their source, or no license field`,
    );
  }
  const sysroot = execFileSync("rustc", ["--print", "sysroot"], {
    cwd: workspace,
    encoding: "utf8",
  }).trim();
  const doc = join(sysroot, "share", "doc", "rust");
  const rustVersion = /^channel\s*=\s*"([^"]+)"/m.exec(
    readFileSync(join(workspace, "rust-toolchain.toml"), "utf8"),
  )?.[1];
  const read = (name) => readFileSync(join(doc, "licenses", name), "utf8");
  if (!existsSync(join(doc, "COPYRIGHT-library.html"))) {
    fail(`the toolchain at ${sysroot} has no share/doc/rust/COPYRIGHT-library.html`);
  }
  let std;
  try {
    std = stdEntries({
      rustVersion,
      licenses: {
        mit: read("MIT.txt"),
        apache: read("Apache-2.0.txt"),
        unicode: read("Unicode-3.0.txt"),
        llvmException: read("LLVM-exception.txt"),
      },
      copyrightHtml: readFileSync(join(doc, "COPYRIGHT-library.html"), "utf8"),
      names: STD_VENDORED,
    });
  } catch (error) {
    fail(error.message);
  }
  // The standard library and its vendored crates are linked into each
  // artifact (a target uses the ones its platform needs).
  const stdIds = std.map((e) => `${e.name}-${e.version}`);
  for (const a of artifacts) {
    a.crates.push(...stdIds);
  }
  for (const e of std) {
    linkedStd.push({ name: e.name, version: e.version });
  }
  return { artifacts, entries: [...entries, ...std], linked: [...crates.values(), ...linkedStd] };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { artifacts, entries, linked } = collect();
  const document = `${TITLE}\n\n${render({ artifacts, entries })}`;
  const missing = missingNotices(linked, document);
  if (missing.length > 0) {
    fail(`no notice for ${missing.join(", ")}`);
  }
  if (process.argv.includes("--check")) {
    let committed;
    try {
      committed = readFileSync(NOTICES_FILE, "utf8");
    } catch {
      fail("wasm/THIRD-PARTY-NOTICES.md is missing; run `npm run runtime:notices`");
    }
    const absent = missingNotices(linked, committed);
    if (absent.length > 0) {
      fail(
        `wasm/THIRD-PARTY-NOTICES.md has no notice for the linked crate(s) ${absent.join(", ")}; run \`npm run runtime:notices\` and commit it`,
      );
    }
    if (committed !== document) {
      fail(
        "wasm/THIRD-PARTY-NOTICES.md isn't what Cargo.lock and the toolchain give; run `npm run runtime:notices` and commit it",
      );
    }
    console.log(
      `cesium-runtime: wasm/THIRD-PARTY-NOTICES.md covers all ${linked.length} linked crates and the Rust standard library`,
    );
  } else {
    writeFileSync(NOTICES_FILE, document);
    console.log(
      `cesium-runtime: wrote wasm/THIRD-PARTY-NOTICES.md (${linked.length} crates and the Rust standard library)`,
    );
  }
}
