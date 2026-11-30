// The slot hold (docs/design/pick-query-service.md, section 2): every GPU
// read that carries draw IDs (a pick, a ray cast that fills hit slots) is
// counted from its encode until its slots are turned into identity, or it
// fails, an aborted map included. A draw removed while such reads are in
// flight keeps its slot, its first-ID range and the CPU part of its record
// until every read begun before its removal has ended, so the slot a
// readback names always means the draw that held it then. The same rule as
// `destroyGpu`'s deferred destruction, for slots instead of buffers.

/** @internal One read that carries draw IDs: `end` once, in a `finally`. */
export interface IdRead {
  /** Ends the read (again: nothing). Held slots no read still needs are released. */
  end(): void;
}

/** @internal A world's reads in flight, and the removals they hold. */
export class SlotHold {
  private seq = 0;
  /** Reads in flight, by their sequence number. */
  private readonly reads = new Set<number>();
  /** Removals waiting, in removal order: the last read they wait on, and the release. */
  private readonly held: Array<{ until: number; release: () => void }> = [];

  /** Reads in flight. */
  get inFlight(): number {
    return this.reads.size;
  }

  /** Removals held. */
  get holding(): number {
    return this.held.length;
  }

  /** A read begins: its encode is now, or about to be. */
  begin(): IdRead {
    const seq = ++this.seq;
    this.reads.add(seq);
    let ended = false;
    return {
      end: () => {
        if (ended) {
          return;
        }
        ended = true;
        this.reads.delete(seq);
        this.sweep();
      },
    };
  }

  /**
   * A draw was removed: `release` gives back its slot, range and record
   * once the reads in flight now have ended, or at once with none.
   */
  hold(release: () => void): void {
    if (this.reads.size === 0) {
      release();
      return;
    }
    this.held.push({ until: this.seq, release });
  }

  private sweep(): void {
    let oldest = Infinity;
    for (const seq of this.reads) {
      oldest = Math.min(oldest, seq);
    }
    // Removals are in order, so those no read waits on are a prefix.
    let n = 0;
    while (n < this.held.length && this.held[n]!.until < oldest) {
      n++;
    }
    for (const { release } of this.held.splice(0, n)) {
      release();
    }
  }
}
