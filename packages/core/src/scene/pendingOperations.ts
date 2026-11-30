// The registry of pending operations (CS-1469's mechanism; the pick query
// service is its first user, docs/design/pick-query-service.md, section 1):
// every operation it opens settles exactly once, and only through the
// registry's owner, which keeps the registry private. Ending the owner
// settles what is still pending (`settleAll`), so nothing is left waiting.

/** @internal An operation the registry opened: its number and its promise. */
export interface PendingOperation<T> {
  readonly id: number;
  readonly promise: Promise<T>;
}

/** @internal Operations waiting to settle, each settled once. */
export class PendingOperations<T> {
  private next = 0;
  /** Each pending operation's resolver, in the order they were opened. */
  private readonly pending = new Map<number, (value: T) => void>();

  /** Operations still pending. */
  get size(): number {
    return this.pending.size;
  }

  /** Opens an operation: its promise settles when `settle` names its number. */
  open(): PendingOperation<T> {
    const id = ++this.next;
    const promise = new Promise<T>((resolve) => {
      this.pending.set(id, resolve);
    });
    return { id, promise };
  }

  /** Whether `id` is still pending. */
  has(id: number): boolean {
    return this.pending.has(id);
  }

  /**
   * Settles `id` with `value`: true when it was pending, false when it had
   * settled already (or never was), and nothing happens.
   */
  settle(id: number, value: T): boolean {
    const resolve = this.pending.get(id);
    if (!resolve) {
      return false;
    }
    this.pending.delete(id);
    resolve(value);
    return true;
  }

  /** Settles every pending operation, oldest first, with what `value` gives for it. Returns how many. */
  settleAll(value: (id: number) => T): number {
    const ids = [...this.pending.keys()];
    for (const id of ids) {
      this.settle(id, value(id));
    }
    return ids.length;
  }
}
