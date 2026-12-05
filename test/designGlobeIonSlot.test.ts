// The design globe's first ion slot (CS-1746): what the Metrostation model
// says about its frame (each fact with its source, "Can't tell" where its
// tileset.json says nothing), what the slot says when the key expired or was
// refused (the reason named, never a blank), and the slot's load. The host's
// iTwin loader is a fake; no key and no network are used.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  centerText,
  createIonSlot,
  failureText,
  slotFacts,
  type IonSlotDeps,
  type SlotInputs,
} from "../examples/design-globe/ionSlot.ts";
import { ION_SLOTS } from "../examples/design-globe/sites.ts";
import { readGeoreference } from "../packages/crs/src/engineering/georeferenceTileset.ts";
import type { ExampleITwinError } from "../examples/types.ts";

const SLOT = {
  label: "Metrostation (share key)",
  iModelId: "id",
  keyExpires: "2027-01-01",
};
const BEFORE = Date.parse("2026-12-05T00:00:00Z");
const AFTER = Date.parse("2027-01-02T00:00:00Z");
const SAME_DAY = Date.parse("2027-01-01T12:00:00Z");
const same = (text: string) => text;

const itwinError = (
  reason: ExampleITwinError["reason"],
  message: string,
  status?: number,
): ExampleITwinError =>
  Object.assign(new Error(message), {
    name: "ExampleITwinError",
    reason,
    ...(status !== undefined ? { status } : {}),
  });

const CENTER = { latitude: 39.947403, longitude: -75.140745, height: 14.06 };

describe("the ion slots", () => {
  it("fill the first with Metrostation's iModel and leave the second empty", () => {
    expect(ION_SLOTS).toHaveLength(2);
    expect(ION_SLOTS[0]).toEqual({
      label: "Metrostation (share key)",
      iModelId: "669dde67-eb69-4e0b-bcf2-f722eee94746",
      keyExpires: "2027-01-01",
    });
    expect(ION_SLOTS[1]).toEqual({ label: "Your long iModel" });
  });
});

describe("slotFacts", () => {
  const undeclared: SlotInputs = {
    extensions: {},
    georeference: undefined,
    center: CENTER,
  };

  it("says it can't tell the CRS of a tileset that declares none, and where it looked", () => {
    const [crs] = slotFacts(undeclared);
    expect(crs).toMatchObject({
      label: "Coordinate system",
      value: "Can't tell",
      unknown: true,
    });
    expect(crs!.source).toMatch(/BENTLEY_engineering_frame/);
    expect(crs!.source).toMatch(/declares no extensions/);
  });

  it("names the extensions a tileset does declare", () => {
    const [crs] = slotFacts({
      ...undeclared,
      extensions: { EXT_other: {} },
    });
    expect(crs!.source).toMatch(/its extensions are EXT_other/);
  });

  it("gives meters from the format, a rigid placement, and the center, each with a source", () => {
    const facts = slotFacts(undeclared);
    expect(facts.map((f) => f.label)).toEqual([
      "Coordinate system",
      "Units",
      "Site center",
      "Placement",
    ]);
    const [, units, site, placement] = facts;
    expect(units).toMatchObject({ value: "Meters", unknown: false });
    expect(units!.source).toMatch(/3D Tiles and glTF/);
    expect(site!.value).toBe(
      "Centered at 39.9474° N, 75.1407° W, 14.1 m above the WGS 84 ellipsoid",
    );
    expect(site!.source).toMatch(/root\.boundingVolume/);
    expect(site!.source).toMatch(/Rotation and scale: can't tell/);
    expect(placement).toMatchObject({ value: "Rigid", unknown: false });
    expect(placement!.source).toMatch(/can't tell/);
    for (const f of facts) {
      expect(f.source.length).toBeGreaterThan(0);
    }
  });

  it("can't tell the site when the root volume wasn't readable", () => {
    const site = slotFacts({ ...undeclared, center: undefined })[2]!;
    expect(site).toMatchObject({ value: "Can't tell", unknown: true });
  });

  it("reads a declared frame's CRS, site and placement from the declaration's paths", () => {
    const georeference = readGeoreference({
      extensions: {
        BENTLEY_engineering_frame: {
          crs: {
            format: "wkid",
            extensions: {
              EXT_geospatial_crs_wkid: {
                authority: "EPSG",
                wkid: 6420,
                vcsWkid: 6360,
              },
            },
          },
          site: {
            origin: [6_000_000, 2_100_000, 0],
            rotation: 0,
            scale: 1.00004,
          },
          placement: { mode: "reprojected" },
        },
      },
    });
    expect(georeference).toBeDefined();
    const facts = slotFacts({ extensions: {}, georeference, center: CENTER });
    expect(facts[0]).toMatchObject({
      value: "EPSG:6420+EPSG:6360",
      unknown: false,
    });
    expect(facts[0]!.source).toMatch(/^tileset\.json, extensions\./);
    expect(facts[2]!.value).toMatch(
      /Origin 6000000, 2100000, 0, rotation 0\.0000°, scale 1\.00004/,
    );
    expect(facts[3]).toMatchObject({ value: "Reprojected" });
    expect(facts[3]!.source).toBe(
      "tileset.json, extensions.BENTLEY_engineering_frame.placement",
    );
  });
});

describe("centerText", () => {
  it("names hemispheres", () => {
    expect(centerText({ latitude: -33.8, longitude: 151.2, height: 0 })).toBe(
      "33.8000° S, 151.2000° E, 0.0 m above the WGS 84 ellipsoid",
    );
  });
});

describe("failureText", () => {
  it("says the key has expired once the day has come, naming the reason and the day", () => {
    const out = failureText(itwinError("refused", "x", 401), SLOT, AFTER, same);
    expect(out.reason).toBe("refused");
    expect(out.message).toBe(
      "The share key has expired: it ran out at the end of 2027-01-01 (UTC), as its holder states it, and the iTwin Platform refused it (HTTP 401). A new key is needed.",
    );
  });

  it("doesn't claim an expiry during the day itself", () => {
    const { message } = failureText(
      itwinError("refused", "x", 401),
      SLOT,
      SAME_DAY,
      same,
    );
    expect(message).not.toMatch(/has expired/);
  });

  it("doesn't claim an expiry before the day", () => {
    const { message } = failureText(
      itwinError("refused", "x", 403),
      SLOT,
      BEFORE,
      same,
    );
    expect(message).toContain("refused the share key (HTTP 403)");
    expect(message).toContain("isn't due to expire until 2027-01-01");
    expect(message).not.toMatch(/has expired/);
  });

  it("says the key may have expired, or be wrong, when the platform gave no readable answer", () => {
    const e = itwinError("no-answer", "x");
    const after = failureText(e, SLOT, AFTER, same);
    expect(after.reason).toBe("no-answer");
    expect(after.message).toContain(
      "may have expired: it ran out at the end of 2027-01-01 (UTC)",
    );
    const before = failureText(e, SLOT, BEFORE, same);
    expect(before.message).toContain("may be wrong or revoked");
    expect(before.message).toContain("isn't due to expire until 2027-01-01");
    expect(before.message).not.toMatch(/may have expired/);
    for (const m of [after.message, before.message]) {
      expect(m).toContain("can't tell a refused key from a network failure");
    }
  });

  it("passes the host's sentence for the other reasons, scrubbed", () => {
    const out = failureText(
      itwinError("no-key", "There is no iTwin share key: paste one."),
      SLOT,
      BEFORE,
      (t) => t.replace("paste", "[x]"),
    );
    expect(out).toEqual({
      reason: "no-key",
      message: "There is no iTwin share key: [x] one.",
    });
  });

  it("says something for an error that isn't the host's, without a token in it", () => {
    const out = failureText(new Error("boom TOKEN-123"), SLOT, BEFORE, (t) =>
      t.replace("TOKEN-123", "[redacted]"),
    );
    expect(out.reason).toBe("unavailable");
    expect(out.message).toBe("The model didn't load: boom [redacted]");
  });
});

describe("createIonSlot", () => {
  afterEach(() => vi.useRealTimers());

  function make(
    addIModel: (id: string) => Promise<unknown>,
    over: Partial<IonSlotDeps> = {},
  ) {
    const tileset = {
      warnings: new Set<string>(),
      firstContentAt: undefined as number | undefined,
      idle: false,
    };
    const timers: Array<() => void> = [];
    const log: string[] = [];
    const slot = createIonSlot({
      id: "ion-0",
      slot: SLOT,
      itwin: {
        addIModel: async (id) => {
          log.push(`add ${id}`);
          return (await addIModel(id)) as never;
        },
      },
      scrub: same,
      now: () => BEFORE,
      changed: () => log.push("changed"),
      flyTo: () => log.push("fly"),
      remove: () => log.push("remove"),
      read: () => ({ extensions: {}, georeference: undefined, center: CENTER }),
      disposed: () => false,
      later: (work) => void timers.push(work),
      ...over,
    });
    const tick = () => timers.splice(0).forEach((t) => t());
    return { slot, tileset, log, tick };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("has no view for an empty slot, and loads nothing", async () => {
    const { slot, log } = make(async () => ({}), {
      slot: { label: "Your long iModel" },
    });
    expect(slot.view(false)).toBeUndefined();
    slot.open();
    await settle();
    expect(log).toEqual([]);
  });

  it("loads, flies there, and states its facts once the first content is in", async () => {
    const h = make(async () => h.tileset);
    expect(h.slot.view(false)!.state).toEqual({ kind: "idle" });
    h.slot.open();
    expect(h.slot.view(true)!.state).toEqual({ kind: "loading" });
    await settle();
    expect(h.log).toContain("fly");
    expect(h.slot.view(true)!.state.kind).toBe("loading");
    h.tileset.firstContentAt = 1;
    h.tileset.idle = true;
    h.tick();
    const view = h.slot.view(true)!;
    expect(view.state.kind).toBe("loaded");
    expect(view.selected).toBe(true);
    if (view.state.kind === "loaded") {
      expect(view.state.facts[0]!.value).toBe("Can't tell");
    }
  });

  it("flies again, without loading again, once it is loaded", async () => {
    const h = make(async () => h.tileset);
    h.slot.open();
    await settle();
    h.slot.open();
    expect(h.log.filter((l) => l.startsWith("add"))).toHaveLength(1);
    expect(h.log.filter((l) => l === "fly")).toHaveLength(2);
  });

  it("shows why it didn't load, and tries again on the next open", async () => {
    let attempt = 0;
    const h = make(
      async () => {
        attempt += 1;
        if (attempt === 1) {
          throw itwinError("refused", "x", 401);
        }
        return h.tileset;
      },
      { now: () => AFTER },
    );
    h.slot.open();
    await settle();
    const failed = h.slot.view(true)!;
    expect(failed.state).toMatchObject({ kind: "failed", reason: "refused" });
    expect(failed.row).toBe("Didn't load: key refused");
    if (failed.state.kind === "failed") {
      expect(failed.state.message).toMatch(
        /has expired: it ran out at the end of 2027-01-01 \(UTC\)/,
      );
    }
    h.slot.open();
    await settle();
    expect(h.slot.view(true)!.state.kind).toBe("loading");
    expect(attempt).toBe(2);
  });

  it("says its tiles failed, and takes the model out so a retry starts clean", async () => {
    const h = make(async () => h.tileset);
    h.slot.open();
    await settle();
    h.tileset.warnings.add("content failed: HTTP 403 for a tile");
    h.tick();
    const view = h.slot.view(true)!;
    expect(view.state).toMatchObject({ kind: "failed", reason: "tiles" });
    expect(h.log).toContain("remove");
    expect(h.slot.tileset()).toBeUndefined();
  });

  it("ignores a load that finishes after the page is left", async () => {
    let disposed = false;
    const h = make(async () => h.tileset, { disposed: () => disposed });
    h.slot.open();
    disposed = true;
    await settle();
    expect(h.log).not.toContain("fly");
  });
});
