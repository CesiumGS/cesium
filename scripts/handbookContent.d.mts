// Types for scripts/handbookContent.mjs: what TypeScript reads of it (the tests).
export interface ProjectState {
  id: string;
  title: string;
  total: number;
  done: number;
  inProgress: number;
  planned: number;
  proposed: number;
  state: string;
}
export interface PinnedRun {
  id: string;
  date: string | null;
  pinned: string | null;
  baseline: string | null;
  candidate: string | null;
  valid: number;
  invalid: number;
  verdict: string;
}
export interface TabHeader {
  status: "current" | "sketch" | "stub";
  checked: string;
  pathsMoved: string | null;
  figures: "spikes" | "observations" | null;
  drift: string | null;
}
export function frontMatter(text: string): Record<string, string | string[]>;
export function stateWords(counts: {
  done: number;
  inProgress: number;
  total: number;
}): string;
export function readProjects(root?: string): Record<string, ProjectState>;
export function verdictWords(card: unknown): string;
export function readPinnedRuns(options?: {
  env?: Record<string, string | undefined>;
}): PinnedRun[];
export const TAB_HEADERS: Record<
  string,
  {
    status: "current" | "sketch" | "stub";
    checked: string;
    pathsMoved?: string;
    figures?: "spikes" | "observations";
    files: string[];
  }
>;
export function readTabHeaders(
  root?: string,
  today?: Date,
): Record<string, TabHeader>;
export function readHandbookContent(options?: {
  root?: string;
  env?: Record<string, string | undefined>;
  today?: Date;
}): {
  projects: Record<string, ProjectState>;
  pinnedRuns: PinnedRun[];
  tabs: Record<string, TabHeader>;
};
