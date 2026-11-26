/**
 * The inspector's Profile section, read from a 2.0 engine
 * (docs/superpowers/plans/2026-11-13-engine-profiles.md, section 6,
 * "Inspector"): the device's facts, the paths chosen for them, and each
 * feature of one view's look, asked, given and why. It reads `view.support`,
 * `view.effective` and the device's facts, and keeps nothing between reads.
 * Support notices are sorted here too: the ones that warn are warnings in
 * Problems, the ones that are only recorded are notes.
 */
import type {
  EffectiveFeature,
  EffectiveSettings,
  EngineError,
  Notice,
  Reason,
  SupportReport,
} from "@cesium/core";
import type { ProfileFeature, ProfileSnapshot } from "./inspectable.ts";

/** What the engine reads of a device, under its renderer's names. */
type Facts =
  | {
      renderer: "webgpu";
      features: readonly string[];
      limitsTier: string;
      adapter: {
        vendor: string;
        architecture: string;
        isFallbackAdapter: boolean;
      };
      probes: { storageWritesRunPerSample: boolean | "unknown" };
      canvasFormat: string;
      emulating?: string;
    }
  | {
      renderer: "webgl2";
      glRenderer: string;
      unmasked: { vendor: string; renderer: string } | undefined;
      angleBackend: string | undefined;
      software: boolean;
      failIfMajorPerformanceCaveat: "accepted" | "refused" | "unknown";
      extensions: readonly string[];
      emulating?: string;
    };

/**
 * The optional WebGPU features the engine asks for, in a fixed order: every
 * one has its slot, granted or not (test/inspectorProfile.test.ts checks the
 * list against the personas').
 */
export const WEBGPU_FEATURES = [
  "core-features-and-limits",
  "indirect-first-instance",
  "timestamp-query",
  "shader-f16",
  "subgroups",
  "float32-filterable",
  "float32-blendable",
  "clip-distances",
  "dual-source-blending",
  "texture-compression-bc",
  "texture-compression-etc2",
  "texture-compression-astc",
] as const;

/** The WebGL 2 extensions the engine's rules and paths read, in a fixed order. */
export const WEBGL2_EXTENSIONS = [
  "EXT_color_buffer_float",
  "EXT_float_blend",
  "EXT_clip_control",
  "WEBGL_multi_draw",
  "OES_texture_float_linear",
  "EXT_disjoint_timer_query_webgl2",
  "EXT_texture_compression_bptc",
  "WEBGL_compressed_texture_astc",
  "WEBGL_compressed_texture_etc",
] as const;

const yesNo = (v: boolean) => (v ? "yes" : "no");

/** A look value as the inspector words it: `true` is "on" (the engine picks the step). */
export function lookWord(value: string | number | boolean): string {
  return value === true ? "on" : value === false ? "off" : String(value);
}

/** A path's diagnostic string, `name: choice (reason)`, in its parts. */
export function parsePath(text: string): {
  name: string;
  choice: string;
  reason: string;
} {
  const colon = text.indexOf(": ");
  if (colon < 0) {
    return { name: text, choice: "", reason: "" };
  }
  const name = text.slice(0, colon);
  const rest = text.slice(colon + 2);
  const open = rest.indexOf(" (");
  return open >= 0 && rest.endsWith(")")
    ? {
        name,
        choice: rest.slice(0, open),
        reason: rest.slice(open + 2, -1),
      }
    : { name, choice: rest, reason: "" };
}

const isRank = (r: Reason) => r.rule.includes(".rank.");

/**
 * The rule shown in the Why column: the support, cost or limit rule that
 * lowered the step (the last one applied), else the rank rule that ordered
 * the steps here; undefined when only the look decided.
 */
export function shownReason(feature: EffectiveFeature): Reason | undefined {
  let lowered: Reason | undefined;
  let ranked: Reason | undefined;
  for (const r of feature.because) {
    if (
      !r.applied ||
      (r.layer !== "support" && r.layer !== "cost" && r.layer !== "limit")
    ) {
      continue;
    }
    if (isRank(r)) {
      ranked = r;
    } else {
      lowered = r;
    }
  }
  return lowered ?? ranked;
}

/** The whole trail, one line a reason, for the row's "i". */
function trailText(
  name: string,
  feature: EffectiveFeature,
  noticed: readonly Notice[],
): string {
  const lines = [
    `${name}: ${feature.importance}, ${feature.scope === "engine" ? "engine-wide" : "this view"}. Asked ${lookWord(feature.asked)}, given ${lookWord(feature.given)}.`,
    ...feature.because.map(
      (r) =>
        `${r.applied ? "✓" : "–"} ${r.rule}: ${r.text}${r.provenance ? ` (${r.provenance})` : ""}${r.applied ? "" : " (matched, not applied)"}`,
    ),
    ...noticed.map(
      (n) =>
        `Notice: ${n.kind}${n.accuracy ? `; accuracy: ${n.accuracy}` : ""}.`,
    ),
  ];
  if (
    !feature.because.some((r) => r.layer !== "catalog" && r.layer !== "view")
  ) {
    lines.push("No rule matched: the best step offered here.");
  }
  return lines.join("\n");
}

/** One feature's row. */
export function featureRow(
  name: string,
  feature: EffectiveFeature,
  notices: readonly Notice[],
): ProfileFeature {
  const reason = shownReason(feature);
  const noticed = notices.filter((n) => n.feature === name);
  const matched = feature.because.some(
    (r) => r.layer !== "catalog" && r.layer !== "view",
  );
  return {
    name,
    scope: feature.scope,
    importance: feature.importance,
    asked: lookWord(feature.asked),
    given: lookWord(feature.given),
    lowered: noticed.length > 0,
    why: reason ? reason.rule : matched ? "none applied" : "no rule matched",
    ruled: reason !== undefined,
    estimated: reason?.provenance?.includes("estimated") ?? false,
    trail: trailText(name, feature, noticed),
  };
}

/** The device's facts as the section's rows, a fixed set per renderer. */
function factsOf(facts: Facts): ProfileSnapshot["facts"] {
  if (facts.renderer === "webgl2") {
    const has = new Set(facts.extensions);
    return {
      adapter: (facts.unmasked?.renderer ?? facts.glRenderer).trim(),
      rows: [
        ["Backend", facts.angleBackend ?? "unknown"],
        ["Software renderer", yesNo(facts.software)],
        ["Performance caveat", facts.failIfMajorPerformanceCaveat],
      ],
      features: WEBGL2_EXTENSIONS.map((name) => ({ name, on: has.has(name) })),
    };
  }
  const has = new Set(facts.features);
  const probe = facts.probes.storageWritesRunPerSample;
  return {
    adapter:
      `${facts.adapter.vendor} ${facts.adapter.architecture}`.trim() ||
      "unknown",
    rows: [
      ["Fallback adapter", yesNo(facts.adapter.isFallbackAdapter)],
      ["Limits tier", facts.limitsTier],
      [
        "Storage writes",
        probe === "unknown"
          ? "unknown"
          : probe
            ? "once a sample"
            : "once a pixel",
      ],
      ["Canvas format", facts.canvasFormat],
    ],
    features: WEBGPU_FEATURES.map((name) => ({ name, on: has.has(name) })),
  };
}

/** The Profile section's snapshot, from one view's public reads and the device's facts. */
export function profileSnapshot(input: {
  facts: Facts;
  support: SupportReport | undefined;
  effective: EffectiveSettings;
  /** The view's name, when the engine has several. */
  view?: string;
  /** Where the engine runs (default: a page has a document). */
  thread?: "main" | "worker";
}): ProfileSnapshot {
  const { facts, support, effective } = input;
  return {
    renderer: facts.renderer === "webgpu" ? "WebGPU" : "WebGL 2",
    thread:
      input.thread ?? (typeof document === "undefined" ? "worker" : "main"),
    fidelity: effective.fidelity,
    ...(facts.emulating !== undefined && { emulating: facts.emulating }),
    ...(input.view !== undefined && { view: input.view }),
    facts: factsOf(facts),
    paths: (support?.paths ?? []).map(parsePath),
    features: Object.entries(effective.features).map(([name, f]) =>
      featureRow(name, f, effective.notices),
    ),
  };
}

/**
 * Whether a support notice warns (and so is a warning in Problems) or is
 * only recorded (a note): `noticeAction` in packages/core/src/profile/notices.ts,
 * which test/inspectorProfile.test.ts holds this to. Without the feature's
 * effective setting, it warns.
 */
export function noticeWarns(
  notice: Notice,
  feature: Pick<EffectiveFeature, "importance" | "because"> | undefined,
): boolean {
  switch (notice.kind) {
    case "stepped":
    case "dropped":
      return false;
    case "unmet":
    case "limited":
      return true;
    case "unsupported":
      if (!feature) {
        return true;
      }
      return (
        feature.importance === "essential" ||
        (feature.importance === "preferred" &&
          feature.because[0]?.layer === "view")
      );
  }
}

/**
 * The engine's errors as Problems' lists: support notices sorted into
 * warnings and notes by `noticeWarns`, every other error an error. Newest
 * first, each with its count.
 */
export function problemLists(
  errors: readonly EngineError[],
  effective: EffectiveSettings | undefined,
): { errors: string[]; warnings: string[]; notes: string[] } {
  const out = {
    errors: [] as string[],
    warnings: [] as string[],
    notes: [] as string[],
  };
  for (const e of [...errors].reverse()) {
    const text = `${e.kind}: ${e.message}${e.count > 1 ? ` (×${e.count})` : ""}`;
    if (e.kind !== "support" || !e.notice) {
      out.errors.push(text);
    } else if (noticeWarns(e.notice, effective?.features[e.notice.feature])) {
      out.warnings.push(text);
    } else {
      out.notes.push(text);
    }
  }
  return out;
}
