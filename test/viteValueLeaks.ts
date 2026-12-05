// What the VITE_ value guard (test/viteValueGuard.ts) has seen leak in the
// current test, and in the current file outside its tests: variable names
// only, never values. A module of its own with no effects, so a test can
// import it without installing the guard.

let leaked = new Set<string>();
let outside = new Set<string>();

/** Records the names of the variables a test's output or failure held. */
export function note(names: readonly string[]): void {
  for (const name of names) {
    leaked.add(name);
  }
}

/** Forgets everything: a file starts clean. */
export function resetLeaked(): void {
  leaked = new Set();
  outside = new Set();
}

/**
 * Sets aside what leaked before a test starts (while the file was
 * collected, in a `beforeAll`, or after the last test's hooks), for the
 * file's own verdict, so each test starts clean.
 */
export function setAsideOutside(): void {
  for (const name of leaked) {
    outside.add(name);
  }
  leaked = new Set();
}

/** What leaked in the file outside its tests, and forgets it. */
export function takeOutside(): string[] {
  setAsideOutside();
  const names = [...outside];
  outside = new Set();
  return names;
}

/**
 * The names the current test has leaked so far, and forgets them, so a test
 * that leaks on purpose (the canary, test/viteValueGuard.test.ts) takes its
 * own and the guard doesn't fail it.
 */
export function takeLeaked(): string[] {
  const names = [...leaked];
  leaked = new Set();
  return names;
}
