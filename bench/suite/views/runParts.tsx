import { Badge } from "@mui/material";
import { svgStatusError } from "@stratakit/icons/status-error";
import { svgStatusSuccess } from "@stratakit/icons/status-success";
import { svgStatusWarning } from "@stratakit/icons/status-warning";
import { svgInfo } from "@stratakit/icons/info";
import { Icon } from "@stratakit/mui";
import type { ReactNode } from "react";
import { cellKey, short, type Summary } from "../data.ts";
import { formatChange } from "./common.tsx";

/**
 * What the Results views (Overview, Runs, Compare, a run's report) share
 * about runs: each run's baseline and candidate, headline changes
 * (candidate over baseline, geometric mean across scenes), the
 * scorecard's verdict and the run's validity, and how they read: change
 * in words, status as a word with a color.
 */

/** The headline metrics, in the order Dyno shows them. */
export const HEADLINES: ReadonlyArray<{
  key: string;
  label: string;
  /** What the metric measures when "faster" doesn't fit. */
  noun?: string;
}> = [
  { key: "cpuP50", label: "CPU per frame" },
  { key: "gpuP50", label: "GPU per frame" },
  { key: "settleMs", label: "Time to settle" },
  // requestAnimationFrame to requestAnimationFrame: what it measures
  // depends on the scenario (FRAME_TIMING.md; the Overview's per-frame
  // table says which).
  { key: "frameP95", label: "Frame interval p95" },
  { key: "bytes", label: "Data downloaded", noun: "data" },
  { key: "heapBytes", label: "JS heap", noun: "memory" },
  { key: "bufferBytes", label: "Buffers", noun: "memory" },
];

export {
  headline,
  incomparableScenes,
  pairOf,
  sceneChanges,
  type SceneChange,
} from "../headlines.ts";

// ------------------------------------------------------------ verdicts

export type Verdict = "pass" | "marginal" | "fail";
export type Validity = "valid" | "warning" | "invalid";

/** The scorecard's verdict (scorecard.mjs), when the run has one. */
export function verdictOf(s: Summary): Verdict | undefined {
  const v = (s as Summary & { scorecard?: { verdict?: string } }).scorecard
    ?.verdict;
  return v === "pass" || v === "marginal" || v === "fail" ? v : undefined;
}

/**
 * The run's validity as its report states it: invalid when nothing
 * measured was valid, warning when anything was flagged; undefined when
 * the run predates validity checks.
 */
export function validityOf(s: Summary): Validity | undefined {
  const v = s.validity;
  if (!v || v.valid + v.warning + v.invalid === 0) {
    return undefined;
  }
  if (v.valid + v.warning === 0) {
    return "invalid";
  }
  return v.warning || v.invalid ? "warning" : "valid";
}

type Tone = "success" | "warning" | "error" | "info" | "secondary";
const ICONS: Partial<Record<Tone, string>> = {
  success: svgStatusSuccess,
  warning: svgStatusWarning,
  error: svgStatusError,
  info: svgInfo,
};

/** A status: an icon and a word, colored (never color alone). */
export function Status({
  tone,
  children,
  title,
}: {
  tone: Tone;
  children: ReactNode;
  title?: string;
}) {
  const icon = ICONS[tone];
  return (
    <Badge
      variant="inline"
      size="small"
      type="muted"
      color={tone}
      title={title}
      badgeContent={
        <>
          {icon && <Icon href={icon} />}
          {children}
        </>
      }
    />
  );
}

const VERDICTS: Record<Verdict, [Tone, string, string]> = {
  pass: ["success", "Pass", "The primary metric improved; no guardrail broke"],
  marginal: [
    "warning",
    "Marginal",
    "The primary metric didn't clearly move, or a guardrail broke in one scene",
  ],
  fail: [
    "error",
    "Fail",
    "The primary metric got worse, or a guardrail broke in two or more scenes",
  ],
};
export function VerdictStatus({ verdict }: { verdict: Verdict | undefined }) {
  if (!verdict) {
    return <span className="none">–</span>;
  }
  const [tone, word, why] = VERDICTS[verdict];
  return (
    <Status tone={tone} title={why}>
      {word}
    </Status>
  );
}

const VALIDITY: Record<Validity, [Tone, string]> = {
  valid: ["success", "Valid"],
  warning: ["warning", "Valid with warnings"],
  invalid: ["error", "Invalid"],
};
export function ValidityStatus({ s }: { s: Summary }) {
  const validity = validityOf(s);
  if (!validity) {
    return <Status tone="secondary">Validity not recorded</Status>;
  }
  const [tone, word] = VALIDITY[validity];
  const v = s.validity!;
  return (
    <Status
      tone={tone}
      title={`${v.valid} valid, ${v.warning} with warnings, ${v.invalid} invalid measurements`}
    >
      {word}
    </Status>
  );
}

/**
 * A run measured with any quiet bar above its default says so (CS-1410):
 * a status beside its validity, the bars in the tooltip. Nothing when the
 * run kept the default bars or predates the record.
 */
export function BusyMachineStatus({ s }: { s: Summary }) {
  if (!s.busyMachine) {
    return null;
  }
  return (
    <Status tone="warning" title={s.busyMachine}>
      Measured on a busy machine
    </Status>
  );
}

// ------------------------------------------------------------ words

/**
 * A change in words ("1.5× faster", "12% less memory"), colored by
 * whether it is better; the raw ratio in the tooltip.
 */
export function Change({
  ratio,
  noun,
  detail,
}: {
  ratio: number | undefined;
  noun?: string;
  detail?: string;
}) {
  const c = formatChange(ratio, { noun });
  const raw =
    ratio !== undefined && Number.isFinite(ratio)
      ? `×${ratio.toPrecision(2)}${detail ? ` (${detail})` : ""}`
      : detail;
  return (
    <span className={`change ${c.tone}`} title={raw}>
      {c.text}
    </span>
  );
}

/** "Oct 31, 18:49": a run's date for lists (ISO in the tooltip). */
export const dateOf = (s: { date: string }) =>
  new Date(s.date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** How many scenes (scene and scenario) a run measured. */
export const sceneCount = (s: Summary) =>
  new Set(s.scenes.map((c) => cellKey(c))).size;

/** A run as one line for pickers: "Oct 31, 18:49 · 5d78f04* · note". */
export const runOption = (s: Summary) =>
  [
    s.name,
    `${dateOf(s)} · ${short(s)}${s.note ? ` · ${s.note}` : ""}${s.sweep ? " (sweep)" : ""}`,
  ] as const;
