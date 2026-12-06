/**
 * Containment, handles and node slots: the engine's lifetime rules
 * (docs/design/lifetime-and-boundary.md, rules 1 to 5; CS-1049, CS-1511).
 *
 * - A `Container` is what every container (the Engine, a World, a View)
 *   uses to end what it holds. Its `end` marks it dead, aborts its signal,
 *   then ends its children newest first, each once. Creating anything in a
 *   dead container throws (`live`).
 * - A node's slot names it by `{ index, generation }` (a view's number,
 *   `View.viewSlot`; a draw's handle): ending it moves the generation on,
 *   so a name made before stops resolving.
 * - `NodeSlots` is state other modules keep on a node: a typed slot per
 *   `SlotKey`, cleared when the node ends. It replaces tables keyed by a
 *   node (rule 5): the state lives on the node and ends with it.
 * - A `CountedPool` is shared counted use (rule 4): each user acquires and
 *   releases, and the resource ends with the last release.
 */

/** Something a container ends: a node, or a child's own end. */
export interface Disposable {
  dispose(): void;
}

/**
 * What a call in flight when its container ends rejects with: an
 * `AbortError`, as an aborted `fetch`'s.
 */
export function abortError(message: string): DOMException {
  return new DOMException(message, "AbortError");
}

/**
 * The one containment primitive every container uses (rule 1). A container
 * holds its children in the order they came. `end` marks it dead, aborts its
 * signal, and ends the children newest first; one that throws is reported
 * and the rest still end. A child's own end takes it out (`contain`'s
 * release), so nothing is ended twice.
 */
export class Container {
  private readonly children: Disposable[] = [];
  private dead_ = false;
  private readonly controller = new AbortController();
  /**
   * Aborted when the container ends: the parent's signal over this one's
   * (one signal tree, which follows containment). A load or job the
   * container starts takes this signal, or a child of it.
   */
  readonly signal: AbortSignal;

  /**
   * @param what What the container is, in messages ("engine", "world",
   *   "view").
   * @param parent The container's container's signal, when there is one.
   */
  constructor(
    readonly what: string,
    parent?: AbortSignal,
  ) {
    this.signal = parent
      ? AbortSignal.any([parent, this.controller.signal])
      : this.controller.signal;
  }

  /** The container has ended (or is ending): nothing is made in it. */
  get dead(): boolean {
    return this.dead_;
  }

  /** Throws when the container has ended, naming `where` and the container. */
  live(where: string): void {
    if (this.dead_) {
      throw new Error(`${where}: the ${this.what} is disposed.`);
    }
  }

  /**
   * Takes `child` in. Throws on a dead container. Returns the release, which
   * the child's own end calls to take itself out.
   */
  contain(child: Disposable, where = "contain"): () => void {
    this.live(where);
    this.children.push(child);
    return () => {
      const at = this.children.lastIndexOf(child);
      if (at >= 0) {
        this.children.splice(at, 1);
      }
    };
  }

  /** How many children it holds now. */
  get size(): number {
    return this.children.length;
  }

  /**
   * Marks the container dead, aborts its signal with `reason`, then ends its
   * children newest first. Each child that throws goes to `report`, and the
   * rest still end. Does nothing a second time.
   */
  end(reason: unknown, report: (error: unknown) => void): void {
    if (this.dead_) {
      return;
    }
    this.dead_ = true;
    this.controller.abort(reason);
    // A child ending may end or take out another: each is ended once, from
    // what is still held.
    while (this.children.length > 0) {
      const child = this.children.pop()!;
      try {
        child.dispose();
      } catch (error) {
        report(error);
      }
    }
  }
}

let nextSlotKey = 0;

/**
 * A slot of state that a module keeps on a node (`NodeSlots`). Make one per
 * kind of state, at module level: `const STATE = new SlotKey<State>("…")`.
 */
export class SlotKey<T> {
  readonly index = nextSlotKey++;
  /** Only for the type: a key holds no value. */
  declare readonly type?: T;
  constructor(readonly name: string) {}
}

/**
 * State other modules keep on a node, one value per `SlotKey` (rule 5: on
 * the node itself, not in a table keyed by it). The node clears it when it
 * ends, so nothing derived from it outlives it.
 */
export class NodeSlots {
  private values: unknown[] = [];

  get<T>(key: SlotKey<T>): T | undefined {
    return this.values[key.index] as T | undefined;
  }

  has(key: SlotKey<unknown>): boolean {
    return this.values[key.index] !== undefined;
  }

  set<T>(key: SlotKey<T>, value: T): T {
    this.values[key.index] = value;
    return value;
  }

  /** The value in `key`'s slot, made by `make` the first time. */
  getOrMake<T>(key: SlotKey<T>, make: () => T): T {
    const value = this.values[key.index] as T | undefined;
    return value !== undefined ? value : this.set(key, make());
  }

  delete(key: SlotKey<unknown>): void {
    this.values[key.index] = undefined;
  }

  /** Drops every slot: the node has ended. */
  clear(): void {
    this.values = [];
  }
}

/**
 * Shared counted use (rule 4): one count per resource key, held by one
 * container. Each user acquires and releases once; `end` runs at the last
 * release, never before.
 */
export class CountedPool<K, V> {
  private readonly entries = new Map<K, { value: V; count: number }>();

  constructor(
    private readonly make: (key: K) => V,
    private readonly end: (value: V, key: K) => void,
  ) {}

  /** Takes one use of `key`'s resource, making it at the first. */
  acquire(key: K): V {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { value: this.make(key), count: 0 };
      this.entries.set(key, entry);
    }
    entry.count++;
    return entry.value;
  }

  /** Gives one use back; the last ends the resource. */
  release(key: K): void {
    const entry = this.entries.get(key);
    if (!entry) {
      return;
    }
    if (--entry.count <= 0) {
      this.entries.delete(key);
      this.end(entry.value, key);
    }
  }

  /** The resource for `key` while it has a user. */
  get(key: K): V | undefined {
    return this.entries.get(key)?.value;
  }

  /** How many users `key`'s resource has. */
  count(key: K): number {
    return this.entries.get(key)?.count ?? 0;
  }

  /** The keys with a user, in the order they were made. */
  keys(): IterableIterator<K> {
    return this.entries.keys();
  }
}
