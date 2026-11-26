// A decoder a test registers (test/workerWatchdog.test.ts): it holds its
// thread in a loop for `ms` milliseconds, as a decoder stuck on a hostile
// file would, so the pool's watchdog has a worker to end. The loop is
// bounded, so a thread the watchdog failed to end still stops.
// Erasable TypeScript only: a Node worker thread imports it.
export default function decode(payload: Readonly<Record<string, unknown>>) {
  const end = Date.now() + (payload.ms as number);
  let spins = 0;
  while (Date.now() < end) {
    spins++;
  }
  return { result: { spins } };
}
