// The `unit` project's setup (CS-1479, test/projects.ts): its files share a
// worker and a module graph, so each file's globals go back to what they
// were before it when it ends, and so does what it did through `vi`, which
// is shared too: its stubbed globals and environment variables, its spies
// and its fake timers. A file that stands up `navigator.gpu`
// (test/fakeGpu.ts), stubs `GPUTextureUsage`, spies on `console.warn` or
// assigns a global leaves the next file what a fresh worker would have
// given it. Vitest runs this before each file.
import { afterAll, vi } from "vitest";
import { putGlobalsBack, snapshotGlobals } from "./globalsSnapshot.ts";

const before = snapshotGlobals(globalThis);
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  putGlobalsBack(globalThis, before);
});
