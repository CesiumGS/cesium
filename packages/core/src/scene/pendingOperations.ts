// The registry of pending operations (CS-1469's mechanism; the pick query
// service is its first user, docs/design/pick-query-service.md, section 1):
// every operation it opens settles exactly once, and only through the
// registry's owner, which keeps the registry private. Ending the owner
// settles what is still pending (`settleAll`, or `close`), so nothing is
// left waiting. The contract it enforces is stated once, in `Engine`'s
// documentation ("Every asynchronous call settles").

/** @internal An operation the registry opened: its number and its promise. */
export interface PendingOperation<T> {
  readonly id: number;
  readonly promise: Promise<T>;
}

/** @internal Operations waiting to settle, each settled once. */
export class PendingOperations<T> {
  private next = 0;
  /** Each pending operation's settlers, in the order they were opened. */
  private readonly pending = new Map<
    number,
    { resolve: (value: T) => void; reject: (error: unknown) => void }
  >();
  /** Set by `close`: what every operation opened after it rejects with. */
  private closed: (() => unknown) | undefined;

  /** Operations still pending. */
  get size(): number {
    return this.pending.size;
  }

  /** Whether `close` ran: every operation opened now rejects at once. */
  get isClosed(): boolean {
    return this.closed !== undefined;
  }

  /**
   * Opens an operation: its promise settles when `settle` or `fail` names
   * its number. Once the registry is closed, it is rejected already.
   */
  open(): PendingOperation<T> {
    const id = ++this.next;
    const closed = this.closed;
    const promise = new Promise<T>((resolve, reject) => {
      if (closed) {
        reject(closed());
      } else {
        this.pending.set(id, { resolve, reject });
      }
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
    const settlers = this.pending.get(id);
    if (!settlers) {
      return false;
    }
    this.pending.delete(id);
    settlers.resolve(value);
    return true;
  }

  /**
   * Rejects `id` with `error`: true when it was pending, false when it had
   * settled already (or never was), and nothing happens.
   */
  fail(id: number, error: unknown): boolean {
    const settlers = this.pending.get(id);
    if (!settlers) {
      return false;
    }
    this.pending.delete(id);
    settlers.reject(error);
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

  /** Rejects every pending operation, oldest first, with what `error` gives for it. Returns how many. */
  failAll(error: (id: number) => unknown): number {
    const ids = [...this.pending.keys()];
    for (const id of ids) {
      this.fail(id, error(id));
    }
    return ids.length;
  }

  /**
   * Ends the registry (its owner ended): every pending operation rejects
   * with what `error` gives, and so does every one opened after. A second
   * close keeps the first one's error for later operations.
   */
  close(error: () => unknown): number {
    this.closed ??= error;
    return this.failAll(() => error());
  }
}
