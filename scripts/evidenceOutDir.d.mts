/** `dir`'s real path (its existing part resolved, the rest appended), and its nearest existing ancestor's. */
export function realTarget(dir: string): { real: string; existing: string };
/** Whether the volume holding `dir`, an existing folder, ignores letter case. */
export function ignoresCase(dir: string): boolean;
/** Whether `inner` is `outer` or inside it, both real paths. */
export function isWithin(outer: string, inner: string, caseless: boolean): boolean;
/** The git working tree or git folder `dir`, an existing folder, is inside, or undefined when git says it is in no repository. Throws when git refuses for any other reason. `run` stands in for spawnSync. */
export function gitTreeOf(dir: string, run?: (...args: any[]) => any): string | undefined;
/** Why the evidence report may not write to `dir`, or undefined when it may; refused too when git can't say. */
export function refuseOutDir(dir: string, root: string, run?: (...args: any[]) => any): string | undefined;
