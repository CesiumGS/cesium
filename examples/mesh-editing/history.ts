import type { EditMesh } from "./mesh.ts";

/**
 * Undo and redo of moves: each step names the vertices it moved and their
 * positions before and after, so undoing writes the "before" back and
 * redoing the "after". A new step after an undo drops what could have been
 * redone. A step that moved nothing is not kept.
 */
export interface Step {
  /** What a person sees in the button's name ("Move vertex 14"). */
  label: string;
  vertices: readonly number[];
  before: Float64Array;
  after: Float64Array;
}

export class History {
  private readonly done: Step[] = [];
  private readonly undone: Step[] = [];

  /** Records a step; false (and nothing kept) when it moved nothing. */
  push(step: Step): boolean {
    if (step.before.every((value, i) => value === step.after[i])) {
      return false;
    }
    this.done.push(step);
    this.undone.length = 0;
    return true;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** The step undo would undo, and the one redo would redo. */
  get nextUndo(): Step | undefined {
    return this.done.at(-1);
  }

  get nextRedo(): Step | undefined {
    return this.undone.at(-1);
  }

  get size(): number {
    return this.done.length;
  }

  /** Undoes the latest step on the mesh; the step, or undefined when there is none. */
  undo(mesh: EditMesh): Step | undefined {
    const step = this.done.pop();
    if (step) {
      write(mesh, step.vertices, step.before);
      this.undone.push(step);
    }
    return step;
  }

  redo(mesh: EditMesh): Step | undefined {
    const step = this.undone.pop();
    if (step) {
      write(mesh, step.vertices, step.after);
      this.done.push(step);
    }
    return step;
  }

  clear(): void {
    this.done.length = 0;
    this.undone.length = 0;
  }
}

function write(
  mesh: EditMesh,
  vertices: readonly number[],
  values: Float64Array,
): void {
  vertices.forEach((v, i) =>
    mesh.positions.set(values.subarray(i * 3, i * 3 + 3), v * 3),
  );
}

/** What the edits need of a drag: the vertices, where they started and where they are. */
interface Moved {
  readonly vertices: readonly number[];
  readonly start: Float64Array;
  end(mesh: EditMesh): Float64Array;
}

/**
 * A drag's one undo step, when it ends: its vertices from where they
 * started to where they are. False, and nothing kept, when it moved nothing.
 */
export function commitDrag(
  history: History,
  mesh: EditMesh,
  drag: Moved,
  label: string,
): boolean {
  return history.push({
    label,
    vertices: drag.vertices,
    before: drag.start.slice(),
    after: drag.end(mesh),
  });
}

/** Moves `vertices` by `offset` (m) at once, as one undo step. False when it moved nothing. */
export function nudge(
  history: History,
  mesh: EditMesh,
  vertices: readonly number[],
  offset: readonly [number, number, number],
  label: string,
): boolean {
  const before = new Float64Array(vertices.length * 3);
  vertices.forEach((v, i) => {
    before.set(mesh.positions.subarray(v * 3, v * 3 + 3), i * 3);
    for (let k = 0; k < 3; k++) {
      mesh.positions[v * 3 + k] = before[i * 3 + k]! + offset[k]!;
    }
  });
  const after = new Float64Array(vertices.length * 3);
  vertices.forEach((v, i) =>
    after.set(mesh.positions.subarray(v * 3, v * 3 + 3), i * 3),
  );
  return history.push({ label, vertices, before, after });
}

/** Puts every vertex back at `original`, as one undo step. False when nothing had moved. */
export function reset(
  history: History,
  mesh: EditMesh,
  original: Float64Array,
): boolean {
  const vertices = Array.from({ length: original.length / 3 }, (_, v) => v);
  const pushed = history.push({
    label: "Reset the mesh",
    vertices,
    before: mesh.positions.slice(),
    after: original.slice(),
  });
  if (pushed) {
    mesh.positions.set(original);
  }
  return pushed;
}
