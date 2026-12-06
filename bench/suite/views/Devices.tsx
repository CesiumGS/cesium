import "./devices.css";
import {
  Badge,
  Link,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "@tanstack/react-router";
import { useMemo } from "react";
import { engineLabel } from "../engines.mjs";
import { geomean, type Summary, when } from "../data.ts";
import {
  acrossDevices,
  browserName,
  configurationValue,
  deviceKeys,
  devicesOf,
} from "../series.mjs";
import { Empty, formatChange, useRuns } from "./common.tsx";
import { HEADLINES, pairOf, sceneChanges } from "./runParts.tsx";

/**
 * Devices (in the Overview, DESIGN.md): each device's latest ordinary run,
 * candidate against baseline per headline metric, as a geometric mean over
 * scenes of that device's own run. How each engine scales across GPUs shows
 * where it is bound. Nothing is averaged across devices (CS-738): the
 * devices' own changes sit side by side, and `AcrossDevices` says in words
 * whether they agree. It was Machines (CS-403).
 */

/** Shorter column headings for the devices table. */
const COLUMN_NAMES: Record<string, string> = {
  cpuP50: "CPU per frame",
  gpuP50: "GPU per frame",
  frameP95: "Frame interval p95",
  settleMs: "Time to settle",
  bytes: "Bytes",
  heapBytes: "JS heap",
  bufferBytes: "Buffers",
};

/** The devices table's metrics, and how each one's change reads. */
const DEVICE_METRICS: Array<[string, string | undefined]> = [
  ["cpuP50", undefined],
  ["gpuP50", undefined],
  ["frameP95", undefined],
  ["settleMs", undefined],
  ["bytes", "data"],
  ["heapBytes", "memory"],
  ["bufferBytes", "memory"],
];

/** One device's latest ordinary run and its own changes. */
interface DeviceRow {
  key: string;
  alias: string;
  class?: string;
  enrolled: boolean;
  runs: number;
  configurations: number;
  hardware?: string;
  s: Summary;
  base: string;
  cand: string;
  /** Per `DEVICE_METRICS`, this run's candidate over baseline. */
  changes: Array<{ ratio: number | undefined; better: number; worse: number }>;
}

/** Each device's row, newest run first. */
function rowsOf(summaries: Summary[]): DeviceRow[] {
  // Sweeps vary the configurations; compare ordinary runs only.
  const plain = summaries.filter((s) => !s.sweep);
  const keys = deviceKeys(summaries);
  return devicesOf(summaries, keys).flatMap((d) => {
    const s = plain.findLast((x) => keys.get(x) === d.key);
    if (!s) {
      return [];
    }
    const { base } = pairOf(s);
    const cand = s.candidate ?? s.configs.find((c) => c !== base) ?? base;
    const changes = DEVICE_METRICS.map(([metric]) => {
      const scenes = sceneChanges(s, metric, { intervals: true });
      return {
        ratio: geomean(scenes.map((c) => c.value)),
        better: scenes.filter((c) => c.separated && c.value < 1).length,
        worse: scenes.filter((c) => c.separated && c.value > 1).length,
      };
    });
    return [
      {
        key: d.key,
        alias: d.alias,
        class: d.class,
        enrolled: d.enrolled,
        runs: d.runs,
        configurations: d.configurations,
        hardware: d.hardware,
        s,
        base,
        cand,
        changes,
      },
    ];
  });
}

/** "Edge on windows": the configuration a device's latest run used. */
const configurationOf = (s: Summary) =>
  [
    browserName(s.configuration?.browser) ??
      browserName(s.browser) ??
      undefined,
    configurationValue(s, "browserMode"),
    configurationValue(s, "os"),
  ]
    .filter(Boolean)
    .join(" · ");

/** The devices table, or what to run when there is nothing to compare. */
export function Devices() {
  const { summaries } = useRuns();
  const rows = useMemo(() => rowsOf(summaries), [summaries]);

  if (!rows.length) {
    return (
      <Empty title="No runs to compare yet">
        Devices compare ordinary runs (a sweep varies the configurations, so it
        doesn't count). On each device, run{" "}
        <code>node bench/suite/cli.mjs run</code>.
      </Empty>
    );
  }

  return (
    <>
      {rows.length === 1 && (
        <Typography
          variant="body-sm"
          color="textSecondary"
          render={<p />}
          className="devices-note"
        >
          One device so far. Runs from others appear here once their results are
          in the results directory.
        </Typography>
      )}
      <div className="devices-table">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Device</TableCell>
              <TableCell>Latest run</TableCell>
              {DEVICE_METRICS.map(([k]) => (
                <TableCell key={k} className="num">
                  {COLUMN_NAMES[k] ?? k}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell render={<th scope="row" />}>
                  <Typography variant="body-md" className="devices-device">
                    {row.alias}
                    {!row.enrolled && (
                      <Tooltip
                        title="This device has no ID: its runs are from before enrollment (dyno device enroll)."
                        describeChild
                      >
                        <Badge
                          variant="inline"
                          size="small"
                          type="outlined"
                          color="secondary"
                          badgeContent="Not enrolled"
                          className="devices-badge"
                        />
                      </Tooltip>
                    )}
                  </Typography>
                  <Typography variant="caption-md" color="textSecondary">
                    {[
                      row.class,
                      `${row.runs} ${row.runs === 1 ? "run" : "runs"}`,
                      row.configurations > 1
                        ? `${row.configurations} configurations`
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Typography>
                  {row.hardware && (
                    <Typography
                      variant="caption-md"
                      color="textTertiary"
                      className="devices-block"
                    >
                      {row.hardware}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <Link
                    render={
                      <RouterLink
                        to="/runs/$run"
                        params={{ run: row.s.name }}
                      />
                    }
                    className="devices-nowrap"
                  >
                    {when(row.s)}
                  </Link>
                  <Typography
                    variant="caption-md"
                    color="textSecondary"
                    className="devices-block"
                  >
                    {engineLabel(row.cand)} against {engineLabel(row.base)}
                  </Typography>
                  {configurationOf(row.s) && (
                    <Typography
                      variant="caption-md"
                      color="textTertiary"
                      className="devices-block"
                    >
                      {configurationOf(row.s)}
                    </Typography>
                  )}
                </TableCell>
                {row.changes.map(({ ratio: g }, i) => {
                  const [metric, noun] = DEVICE_METRICS[i]!;
                  const change = formatChange(g, { noun });
                  return (
                    <TableCell key={metric} className="num">
                      {g === undefined ? (
                        <span className="none">–</span>
                      ) : (
                        <Tooltip
                          title={`×${g.toFixed(2)} (${engineLabel(row.cand)} / ${engineLabel(row.base)}) on ${row.alias}`}
                          describeChild
                        >
                          <span className={change.tone}>{change.text}</span>
                        </Tooltip>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/**
 * What the devices say together, one line per headline metric: "1.2× to
 * 1.4× faster on all 3 devices", or "Mixed: faster on laptop-a and
 * desktop-b, slower on laptop-c". Never a figure averaged across devices.
 * Nothing with fewer than two devices.
 */
export function AcrossDevices() {
  const { summaries } = useRuns();
  const lines = useMemo(() => {
    const rows = rowsOf(summaries);
    if (rows.length < 2) {
      return [];
    }
    return HEADLINES.flatMap((h) => {
      const index = DEVICE_METRICS.findIndex(([metric]) => metric === h.key);
      if (index < 0) {
        return [];
      }
      const verdict = acrossDevices(
        rows.map((r) => ({ device: r.alias, ...r.changes[index]! })),
        { noun: DEVICE_METRICS[index]![1] },
      );
      return verdict.tone === "none" ? [] : [{ label: h.label, ...verdict }];
    });
  }, [summaries]);
  if (!lines.length) {
    return null;
  }
  return (
    <section aria-labelledby="devices-agree" className="devices-agree">
      <Typography variant="subtitle-md" render={<h2 />} id="devices-agree">
        Across devices
      </Typography>
      <ul>
        {lines.map((l) => (
          <li key={l.label} className={`devices-line ${l.tone}`}>
            <Typography variant="body-sm" render={<span />}>
              <b>{l.label}:</b> {l.text}
            </Typography>
          </li>
        ))}
      </ul>
      <Typography variant="caption-md" color="textTertiary" render={<p />}>
        Each device's own latest run, candidate over baseline. Devices are never
        averaged: a figure from one says nothing about another.
      </Typography>
    </section>
  );
}
