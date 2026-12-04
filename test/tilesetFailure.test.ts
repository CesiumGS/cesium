// The examples show the current tileset failure's reason, not the first
// one's (CS-1740).

import { describe, expect, it } from "vitest";
import { tilesetFailure, warningsSeen } from "../examples/tilesetFailure.ts";

describe("tilesetFailure", () => {
  it("shows the warning the failure just raised", () => {
    const warnings = [{ role: "terrain", message: "terrain" }];
    const viewer = { warnings };
    const seen = warningsSeen(viewer);
    warnings.push({ role: "tileset", message: "Viewer: token refused." });
    expect(tilesetFailure(viewer, seen)).toBe("Viewer: token refused.");
  });

  it("shows a second, different failure's own reason, not the first's", () => {
    const warnings: { role: string; message: string }[] = [];
    const viewer = { warnings };
    let seen = warningsSeen(viewer);
    warnings.push({ role: "tileset", message: "Viewer: token refused." });
    expect(tilesetFailure(viewer, seen)).toBe("Viewer: token refused.");
    // The next failure warns again, with its own reason.
    seen = warningsSeen(viewer);
    warnings.push({ role: "tileset", message: "Viewer: network down." });
    expect(tilesetFailure(viewer, seen)).toBe("Viewer: network down.");
  });

  it("falls back to a generic text when no new warning came", () => {
    const warnings = [{ role: "tileset", message: "Viewer: token refused." }];
    const viewer = { warnings };
    const text = tilesetFailure(viewer, warningsSeen(viewer));
    expect(text).not.toContain("token refused");
    expect(text).toContain("didn't load");
  });

  it("names no URL, asset ID or token when there is no new warning", () => {
    const text = tilesetFailure({ warnings: [] }, new Set());
    expect(text).not.toMatch(/https?:|\d{3,}|token/i);
  });
});
