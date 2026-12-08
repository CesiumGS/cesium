/** A crate's folder → the folders of the workspace crates it depends on. */
export type Crates = Readonly<Record<string, readonly string[]>>;

export interface Planted {
  readonly name: string;
  readonly change: Crates;
  readonly expect: readonly string[];
}

export const WORKSPACE: string;
export const LAYERS: Readonly<Record<string, number>>;
export const ALLOWED: Readonly<Record<string, readonly string[]>>;
export const PLANTED: readonly Planted[];
export function readCrates(root?: string): Crates;
export function layeringProblems(crates: Crates): string[];
export function plant(crates: Crates): string;
export function selfCheck(real?: Crates): string[];
