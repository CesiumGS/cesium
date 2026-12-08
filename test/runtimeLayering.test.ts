// The layering of cesium-runtime's crates (CS-1435): no crate depends upward,
// and no front end depends on the runtime. The rule and its table live with
// the crates, in cesium-runtime/scripts/layering.mjs, so the check moves with
// them (CS-2008); this file runs it in 2.0's suite until the move, and goes
// then (CS-2009).
import { describe, expect, it } from "vitest";
import {
  LAYERS,
  layeringProblems,
  PLANTED,
  readCrates,
  selfCheck,
} from "../cesium-runtime/scripts/layering.mjs";

describe("cesium-runtime's crates keep their layers", () => {
  it("the workspace's crates are in the table, and none depends upward", () => {
    const crates = readCrates();
    expect(Object.keys(crates).sort()).toEqual(Object.keys(LAYERS).sort());
    expect(layeringProblems(crates)).toEqual([]);
  });

  it("each front end depends on the tree and on no other crate here", () => {
    const crates = readCrates();
    const fronts = Object.keys(crates).filter((c) => c.startsWith("front-"));
    expect(fronts).toHaveLength(4);
    for (const front of fronts) {
      expect(crates[front]).toEqual(["style-tree"]);
    }
  });

  it("finds each planted violation, and only those", () => {
    expect(PLANTED.length).toBeGreaterThanOrEqual(3);
    expect(selfCheck()).toEqual([]);
  });
});
