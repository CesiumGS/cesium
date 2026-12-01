// How the viewer's "draws when you zoom in closer" note goes (CS-1714): the
// camera moves, the first tile draws, or a few seconds pass, with no click.
// Fake timers and a fake engine; no browser.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLOSER_NOTE_MS,
  watchCloserNote,
} from "../bench/suite/views/loadStages.ts";

/** A fake engine: ticks on demand, a camera and a tileset to move and draw. */
function fakeWatch() {
  const listeners = new Set<() => void>();
  const state = { position: [10, 20, 30] as number[], drawn: false };
  return {
    state,
    listeners,
    tick: () => [...listeners].forEach((listener) => listener()),
    watch: {
      afterTick(check: () => void) {
        listeners.add(check);
        return () => listeners.delete(check);
      },
      position: () => state.position,
      firstTileDrawn: () => state.drawn,
    },
  };
}

describe("the closer note", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("goes when the camera moves", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    watchCloserNote(f.watch, gone);
    f.tick();
    expect(gone).not.toHaveBeenCalled();
    f.state.position = [10, 20, 29];
    f.tick();
    expect(gone).toHaveBeenCalledExactlyOnceWith("moved");
    expect(f.listeners.size).toBe(0);
  });

  it("stays through a camera that holds still, and a move too small to see", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    watchCloserNote(f.watch, gone);
    f.state.position = [10, 20, 30.001];
    for (let i = 0; i < 20; i++) {
      f.tick();
    }
    expect(gone).not.toHaveBeenCalled();
  });

  it("goes when the first tile draws", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    watchCloserNote(f.watch, gone);
    f.state.drawn = true;
    f.tick();
    expect(gone).toHaveBeenCalledExactlyOnceWith("drew");
  });

  it("goes after the timeout, with no tick at all", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    watchCloserNote(f.watch, gone);
    vi.advanceTimersByTime(CLOSER_NOTE_MS - 1);
    expect(gone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(gone).toHaveBeenCalledExactlyOnceWith("timeout");
    expect(f.listeners.size).toBe(0);
  });

  it("goes once, whichever comes first", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    watchCloserNote(f.watch, gone);
    f.state.position = [0, 0, 0];
    f.state.drawn = true;
    f.tick();
    f.tick();
    vi.advanceTimersByTime(CLOSER_NOTE_MS * 2);
    expect(gone).toHaveBeenCalledExactlyOnceWith("drew");
  });

  it("says nothing when stopped (the load was replaced)", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    const stop = watchCloserNote(f.watch, gone);
    stop();
    f.state.position = [0, 0, 0];
    f.tick();
    vi.advanceTimersByTime(CLOSER_NOTE_MS * 2);
    expect(gone).not.toHaveBeenCalled();
    expect(f.listeners.size).toBe(0);
  });

  it("reads the start position when the note comes up, not later", () => {
    const f = fakeWatch();
    f.state.position = [1, 2, 3];
    const gone = vi.fn();
    watchCloserNote(f.watch, gone);
    // The same array mutated in place: the watch kept a copy.
    f.state.position[0] = 500;
    f.tick();
    expect(gone).toHaveBeenCalledExactlyOnceWith("moved");
  });

  it("takes a different timeout", () => {
    const f = fakeWatch();
    const gone = vi.fn();
    watchCloserNote(f.watch, gone, 50);
    vi.advanceTimersByTime(50);
    expect(gone).toHaveBeenCalledExactlyOnceWith("timeout");
  });
});
