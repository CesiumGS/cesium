/**
 * GPU resources freed while a tick is being recorded wait for the tick's
 * submit (CS-972). A tick's command buffers already bind what was recorded
 * before (a world's bundle, a custom shader's group), and WebGPU rejects a
 * submit that uses a destroyed buffer. So code a host runs inside a tick
 * (a post stage's `perView` that revokes a render feature or destroys a
 * world) frees nothing the submit needs: what it frees is destroyed after
 * `queue.submit` returns. Outside a tick it is destroyed at once, as before.
 */
export interface Destroyable {
  destroy(): void;
}

export class DeferredDestroys {
  /** Ticks being recorded (one; more only if a tick nests). */
  private depth = 0;
  private readonly pending: Destroyable[] = [];

  /** Whether a tick is being recorded. */
  get ticking(): boolean {
    return this.depth > 0;
  }

  /** What waits for the tick's submit. */
  get waiting(): number {
    return this.pending.length;
  }

  /** A tick starts recording. */
  begin(): void {
    this.depth++;
  }

  /**
   * A tick has submitted (or stopped): when it was the outermost, what
   * waited is destroyed, in the order it was freed. One failing doesn't
   * keep the rest; the first failure is thrown after.
   */
  end(): void {
    this.depth = Math.max(0, this.depth - 1);
    if (this.depth > 0) {
      return;
    }
    let failure: unknown;
    let failed = false;
    for (const resource of this.pending.splice(0)) {
      try {
        resource.destroy();
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
      }
    }
    if (failed) {
      throw failure;
    }
  }

  /** Destroys `resource` now, or after the tick's submit when a tick is being recorded. */
  destroy(resource: Destroyable): void {
    if (this.depth > 0) {
      this.pending.push(resource);
    } else {
      resource.destroy();
    }
  }
}
