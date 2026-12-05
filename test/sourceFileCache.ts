// Parsed source files, kept across the programs a test file builds
// (CS-1615). A test that plants a violation in a snippet builds a program for
// it, and each program parsed the same libraries (lib.dom, the WebGPU types)
// and the engine's sources again. The compiler's own language service shares
// parsed files between programs this way (its document registry).
//
// A file on disk is kept by its name, the language version and the module
// format it was parsed for, and by its modification time and size: one that
// changed on disk is parsed again. The key leaves out the other parse and
// bind settings (setParentNodes, moduleDetection, jsDocParsingMode, strict),
// so the hosts that share it must agree on them. A test's own snippets (served from memory
// by a host that wraps this one) never reach it.
import { statSync } from "node:fs";
import ts from "typescript";

interface Kept {
  readonly stamp: string;
  readonly file: ts.SourceFile;
}

const kept = new Map<string, Kept>();

/** A file's modification time and size, or undefined when there is none. */
function stamp(name: string): string | undefined {
  try {
    const { mtimeMs, size } = statSync(name);
    return `${mtimeMs}:${size}`;
  } catch {
    return undefined;
  }
}

/**
 * `host`, with the files it reads from disk parsed once per name, language
 * version and module format. Wrap the host before adding in-memory files
 * to it.
 */
export function withSourceFileCache(host: ts.CompilerHost): ts.CompilerHost {
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersionOrOptions, ...rest) => {
    const options =
      typeof languageVersionOrOptions === "object"
        ? languageVersionOrOptions
        : { languageVersion: languageVersionOrOptions };
    const key = `${name}|${options.languageVersion}|${options.impliedNodeFormat}`;
    const now = stamp(name);
    const known = kept.get(key);
    if (known && known.stamp === now) {
      return known.file;
    }
    const file = read(name, languageVersionOrOptions, ...rest);
    if (file && now !== undefined) {
      kept.set(key, { stamp: now, file });
    }
    return file;
  };
  return host;
}

const parsedTexts = new Map<string, Map<string, ts.SourceFile>>();

/**
 * `text` parsed as `file` (the latest language version, parents set), once
 * per file name and text. A test file that walks every package's sources in
 * several tests parses each one once. The key is the text itself, so a
 * planted edit is a parse of its own, never a stale one; and the result is
 * only read, never changed.
 */
export function parseOnce(file: string, text: string): ts.SourceFile {
  let byText = parsedTexts.get(file);
  if (!byText) {
    byText = new Map();
    parsedTexts.set(file, byText);
  }
  let source = byText.get(text);
  if (!source) {
    source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    byText.set(text, source);
  }
  return source;
}

/** `read`'s result, made on the first call and handed out after it. */
export function once<T>(read: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: read() }).value;
}
