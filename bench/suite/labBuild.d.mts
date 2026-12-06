// Types for labBuild.mjs (only what the tests read).
export interface LabBuild {
  commit: string | null;
  dirty: boolean | null;
  source: "snapshot" | "worktree" | "url";
  renderer: {
    vendor: string | null;
    architecture: string | null;
    description: string | null;
    class: string;
  };
}
export function buildRecord(
  input: {
    source: "snapshot" | "worktree" | "url";
    root?: string;
    sha?: string;
    adapter?: {
      vendor?: string;
      architecture?: string;
      description?: string;
    } | null;
  },
  run?: (root: string, args: string[]) => string,
): LabBuild;
