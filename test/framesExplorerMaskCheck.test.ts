// The frames explorer's mask check (examples/frames-explorer/sightLines.ts):
// it shows our terrain's ± only when every sight line states a figure. One
// that states none is not 0 m (decision CS-1016).
import { describe, expect, it } from "vitest";
import { maskCheckText } from "../examples/frames-explorer/sightLines.ts";

type Results = Parameters<typeof maskCheckText>[1];

const line = (azimuth: number, meters?: number) => ({
  azimuth,
  elevation: 5,
  r: {
    clear: undefined,
    accuracy: { ...(meters !== undefined && { meters }), note: "terrain" },
  },
});

describe("the mask check's terrain error", () => {
  it("states the largest ± when every line states one", () => {
    const view = maskCheckText("DSS-43", [
      line(10, 2),
      line(20, 3),
    ] as unknown as Results);
    expect(view.text).toMatch(/within our terrain's ±/);
    expect(view.meters).toBe(3);
  });

  it("states none when a line states none: never the others' figure, never 0", () => {
    const view = maskCheckText("DSS-43", [
      line(10, 2),
      line(20),
    ] as unknown as Results);
    expect(view.text).not.toMatch(/±/);
    expect(view.text).toMatch(/which a line doesn't state/);
    expect(view.meters).toBeUndefined();
  });
});
