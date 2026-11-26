// What a frame resolver with no `accuracy` says of a route. Exactness is
// declared, never inferred from a transform's form (decision CS-1322): a
// frame is exact in itself, an affine step is unstated, and a curvilinear
// map reads its own σ.
import { describe, expect, it } from "vitest";
import {
  routeAccuracyAsked,
  type FrameKey,
  type FrameResolver,
} from "../packages/core/src/camera/frameResolver.ts";
import type {
  CurvilinearMap,
  RouteStep,
} from "../packages/core/src/camera/route.ts";

const a: FrameKey = { name: "a" };
const b: FrameKey = { name: "b" };

const map = (accuracy?: CurvilinearMap["accuracy"]): RouteStep => ({
  kind: "curvilinear",
  inverse: false,
  curvilinearMap: {
    from: a,
    to: b,
    revision: 0,
    description: "a host's warp",
    ...(accuracy !== undefined && { accuracy }),
    forward: (p, out) => {
      out.set([p[0]!, p[1]!, p[2]!]);
      return out;
    },
  },
});
const matrix = (): RouteStep => ({
  kind: "affine",
  matrix: new Float64Array(16),
});
const resolverOf = (...steps: RouteStep[]): Pick<FrameResolver, "route"> => ({
  route: (frame, base, seconds) => ({
    frame,
    base,
    seconds,
    revision: 0,
    steps,
  }),
});

describe("routeAccuracyAsked", () => {
  it("a frame is exact in itself, whatever the resolver", () => {
    expect(routeAccuracyAsked({}, a, a, 0).meters).toBe(0);
  });

  it("an affine table that states no accuracy is unstated, naming the step", () => {
    const one = routeAccuracyAsked(resolverOf(matrix()), a, b, 0);
    expect(one.meters).toBeUndefined();
    expect(one.note).toMatch(/affine placement of a in b/);
    expect(one.note).not.toMatch(/step \d of/);
    const two = routeAccuracyAsked(
      resolverOf(map({ sigma: 0 }), matrix()),
      a,
      b,
      0,
    );
    expect(two.meters).toBeUndefined();
    expect(two.note).toMatch(/\(step 2 of 2\)/);
  });

  it("a resolver with no route has one affine step, so it is unstated too", () => {
    const none = routeAccuracyAsked({}, a, b, 0);
    expect(none.meters).toBeUndefined();
    expect(none.note).toMatch(/affine placement/);
  });

  it("curvilinear maps add their stated σ in quadrature; one stating none is unstated, naming it", () => {
    expect(
      routeAccuracyAsked(resolverOf(map({ sigma: 0 })), a, b, 0).meters,
    ).toBe(0);
    expect(
      routeAccuracyAsked(
        resolverOf(map({ sigma: 3 }), map({ sigma: 4 })),
        a,
        b,
        0,
      ).meters,
    ).toBe(5);
    const silent = routeAccuracyAsked(
      resolverOf(map({ sigma: 3 }), map()),
      a,
      b,
      0,
    );
    expect(silent.meters).toBeUndefined();
    expect(silent.note).toMatch(/a host's warp states no accuracy/);
    const bound = routeAccuracyAsked(resolverOf(map({ bound: 2 })), a, b, 0);
    expect(bound.meters).toBeUndefined();
    expect(bound.note).toMatch(
      /states only a worst-case bound of 2 m, not a σ/,
    );
  });

  it("a route that can't be read states nothing", () => {
    const broken: Pick<FrameResolver, "route"> = {
      route: () => {
        throw new Error("loading");
      },
    };
    const asked = routeAccuracyAsked(broken, a, b, 0);
    expect(asked.meters).toBeUndefined();
    expect(asked.note).toMatch(/can't be read \(loading\)/);
  });
});
