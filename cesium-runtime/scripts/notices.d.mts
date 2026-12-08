export interface Linked {
  name: string;
  version: string;
  license: string | null;
  repository: string | null;
  dir: string;
}
export interface Metadata {
  packages: {
    id: string;
    name: string;
    version: string;
    source: string | null;
    license?: string | null;
    license_file?: string | null;
    repository?: string | null;
    manifest_path: string;
    targets: { kind: string[] }[];
  }[];
  resolve: {
    nodes: {
      id: string;
      deps: { pkg: string; dep_kinds: { kind: string | null }[] }[];
    }[];
  };
}
export const TITLE: string;
export const STD_VENDORED: string[];
export function linkedCrates(metadata: Metadata, rootName: string): Linked[];
export function noticeFiles(dir: string): { file: string; text: string }[];
export function parseStdCopyright(html: string): {
  name: string;
  version: string;
  license: string;
  url: string;
  notices: { file: string; text: string }[];
}[];
export function render(input: {
  artifacts: { name: string; crates: string[] }[];
  entries: {
    name: string;
    version: string;
    license: string;
    source?: string;
    repository?: string | null;
    note?: string;
    copyright?: string;
    notices: { file: string; text: string }[];
  }[];
}): string;
export function namedCrates(document: string): Set<string>;
export function missingNotices(
  linked: { name: string; version: string }[],
  document: string,
): string[];
