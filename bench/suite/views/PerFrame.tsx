import {
  Link,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "@tanstack/react-router";
import { useMemo } from "react";
import { engineLabel, engineOf } from "../engines.mjs";
import { isCurrentGpuTimer } from "../gpuTimer.mjs";
import { short, type Cell, type Summary } from "../data.ts";
import { Choice, Section, useStored } from "./common.tsx";
import { dateOf, pairOf } from "./runParts.tsx";

/**
 * The Overview's per-frame comparison (FRAME_TIMING.md): CPU and GPU time
 * per frame and the frame interval, side by side for the baseline and
 * the candidate, in milliseconds, for one scenario of the latest run that
 * measured an orbit (a startup-only run measures none; the table then
 * names the run it comes from).
 * The tiles above give ratios; this gives the numbers they come from,
 * each labeled for how it was measured.
 */

/** The orbit scenarios, in the order they're offered, and their names. */
const SCENARIOS: ReadonlyArray<readonly [string, string]> = [
  ["paced-orbit", "Orbit, GPU-paced"],
  ["cold-orbit", "Orbit, vsync"],
  ["uncapped-orbit", "Orbit, uncapped"],
  ["warm-orbit", "Orbit, warm cache"],
];

/** What the frame interval means in each scenario. */
const INTERVAL: Record<string, string> = {
  "paced-orbit":
    "Each tick waits for the GPU to finish the frame, so the interval is a frame's whole cost, CPU and GPU, measured the same way for both engines.",
  "cold-orbit":
    "With vsync, the interval is whole display refreshes: a frame that misses one waits for the next.",
  "warm-orbit":
    "With vsync, the interval is whole display refreshes: a frame that misses one waits for the next.",
  "uncapped-orbit":
    "Uncapped, the interval is how often the page submits a frame, not what one costs: requestAnimationFrame doesn't wait for the GPU, so an engine whose GPU work is queued reads low until the queue backs up, then stalls.",
};

const COLUMNS = [
  ["cpuP50", "CPU per frame", "p50"],
  ["gpuP50", "GPU per frame", "p50"],
  ["frameP95", "Frame interval", "p95"],
] as const;

const scenarioOf = (c: Cell) => c.scenario ?? "cold-orbit";

/** Below this many measured frames, a GPU median shows its count. */
const FEW_FRAMES = 30;

/**
 * Why a cell has no value: the engine didn't run the scene in that orbit,
 * it has no GPU timer here, or its GPU time is an older timer's (kept
 * apart, gpuTimer.mjs).
 */
function missing(cell: Cell | undefined, key: string): string {
  if (!cell) {
    return "not run";
  }
  if (key === "gpuP50") {
    return cell.gpuTimer !== undefined && !isCurrentGpuTimer(cell.gpuTimer)
      ? "older timer"
      : "no timer";
  }
  return "not measured";
}

function ms(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) {
    return "–";
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ms`;
}

/** The baseline, then the candidate when there is one. */
function configsOf(s: Summary): string[] {
  const { base, cand } = pairOf(s);
  return cand ? [base, cand] : [base];
}

/**
 * Whether both of a run's engines measured something per frame in one
 * orbit of one scene (a scene only 2.0 draws doesn't compare).
 */
function hasOrbit(s: Summary): boolean {
  const configs = configsOf(s);
  const measured = (c: Cell) =>
    SCENARIOS.some(([id]) => id === scenarioOf(c)) &&
    c.metrics.cpuP50 !== undefined;
  return (
    configs.length === 2 &&
    s.scenes.some(
      (c) =>
        c.config === configs[0] &&
        measured(c) &&
        s.scenes.some(
          (d) =>
            d.config === configs[1] &&
            d.scene === c.scene &&
            scenarioOf(d) === scenarioOf(c) &&
            measured(d),
        ),
    )
  );
}

/**
 * `runs`: ordinary runs, oldest first, as the Overview reads them; the
 * table shows the latest with an orbit, and says so when that isn't
 * `runs`' last.
 */
export function PerFrame({ runs }: { runs: Summary[] }) {
  const latest = useMemo(() => runs.findLast(hasOrbit), [runs]);
  if (!latest) {
    return null;
  }
  return <PerFrameOf latest={latest} newest={latest === runs.at(-1)} />;
}

function PerFrameOf({ latest, newest }: { latest: Summary; newest: boolean }) {
  const configs = useMemo(() => configsOf(latest), [latest]);
  // Orbit scenarios this run measured, with something per frame.
  const offered = useMemo(
    () =>
      SCENARIOS.filter(([id]) =>
        latest.scenes.some(
          (c) => scenarioOf(c) === id && c.metrics.cpuP50 !== undefined,
        ),
      ),
    [latest],
  );
  const [stored, setStored] = useStored<string>(
    "dyno.overview.perFrameScenario",
    "paced-orbit",
  );
  const scenario = offered.some(([id]) => id === stored)
    ? stored
    : offered[0]?.[0];
  const rows = useMemo(() => {
    if (!scenario) {
      return [];
    }
    const byScene = new Map<string, { title: string; cells: Cell[] }>();
    for (const c of latest.scenes) {
      if (scenarioOf(c) !== scenario || !configs.includes(c.config)) {
        continue;
      }
      const row = byScene.get(c.scene) ?? { title: c.title, cells: [] };
      row.cells.push(c);
      byScene.set(c.scene, row);
    }
    return [...byScene.entries()].map(([scene, row]) => ({ scene, ...row }));
  }, [latest, configs, scenario]);

  if (!scenario) {
    return null;
  }
  // Short names in the columns ("1.x", "2.0"); the builds below the table.
  const kinds: string[] = configs.map(engineOf);
  const names =
    new Set(kinds).size === kinds.length
      ? kinds
      : configs.map((c) => engineLabel(c));
  const value = (cells: Cell[], config: string, key: string) =>
    cells.find((c) => c.config === config)?.metrics[key]?.median;
  const show = (cells: Cell[], config: string, key: string) => {
    const cell = cells.find((c) => c.config === config);
    const v = cell?.metrics[key]?.median;
    if (v === undefined || !Number.isFinite(v)) {
      return (
        <Typography variant="caption-md" color="textTertiary">
          {missing(cell, key)}
        </Typography>
      );
    }
    const frames = key === "gpuP50" ? value(cells, config, "gpuSamples") : 0;
    return (
      <>
        {ms(v)}
        {frames !== undefined && frames > 0 && frames < FEW_FRAMES && (
          <Typography
            variant="caption-md"
            color="textSecondary"
            render={<div />}
          >
            {Math.round(frames)} frames
          </Typography>
        )}
      </>
    );
  };
  const gpuMeasured = rows.some((r) =>
    configs.some((config) => value(r.cells, config, "gpuP50") !== undefined),
  );

  return (
    <Section
      title="Per frame, both engines"
      description={
        <>
          Medians over the repetitions, in milliseconds, for one scenario of{" "}
          {newest
            ? "the latest run"
            : "the latest run that measured both engines in an orbit"}
          ,{" "}
          <Link
            render={
              <RouterLink to="/runs/$run" params={{ run: latest.name }} />
            }
          >
            {dateOf(latest)}
          </Link>{" "}
          · <span className="res-mono">{short(latest)}</span>.
        </>
      }
    >
      {offered.length > 1 && (
        <div className="res-perframe-choice">
          <Choice
            label="Scenario"
            value={scenario}
            options={offered}
            onChange={setStored}
            minWidth={200}
          />
        </div>
      )}
      <div
        className="res-perframe"
        role="region"
        aria-label="Per frame, both engines"
        tabIndex={0}
      >
        <Table size="small" className="res-table">
          <TableHead>
            <TableRow>
              <TableCell rowSpan={2} render={<th scope="col" />}>
                Scene
              </TableCell>
              {COLUMNS.map(([key, label, stat]) => (
                <TableCell
                  key={key}
                  colSpan={configs.length}
                  align="center"
                  className="res-perframe-group"
                  render={<th scope="colgroup" />}
                >
                  {label}, {stat}
                </TableCell>
              ))}
            </TableRow>
            <TableRow>
              {COLUMNS.flatMap(([key]) =>
                configs.map((config, i) => (
                  <TableCell
                    key={`${key}|${config}`}
                    align="right"
                    className={`res-nowrap${i === 0 ? " res-perframe-group" : ""}`}
                    render={<th scope="col" />}
                  >
                    {names[i]}
                  </TableCell>
                )),
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.scene}>
                <TableCell render={<th scope="row" />}>{r.title}</TableCell>
                {COLUMNS.flatMap(([key]) =>
                  configs.map((config, i) => (
                    <TableCell
                      key={`${key}|${config}`}
                      align="right"
                      className={`num res-nowrap${i === 0 ? " res-perframe-group" : ""}`}
                    >
                      {show(r.cells, config, key)}
                    </TableCell>
                  )),
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {names !== kinds ? null : (
        <Typography
          variant="caption-md"
          color="textSecondary"
          render={<p />}
          className="res-perframe-builds"
        >
          {configs.map((c, i) => `${kinds[i]}: ${engineLabel(c)}`).join(" · ")}
        </Typography>
      )}
      <dl className="res-perframe-notes">
        <Typography variant="caption-md" color="textSecondary" render={<dt />}>
          CPU per frame
        </Typography>
        <Typography variant="caption-md" color="textSecondary" render={<dd />}>
          Main-thread time inside the engine's frame call, the same for both
          engines.
        </Typography>
        <Typography variant="caption-md" color="textSecondary" render={<dt />}>
          GPU per frame
        </Typography>
        <Typography variant="caption-md" color="textSecondary" render={<dd />}>
          Each engine's own timer queries on the GPU's clock, the median of the
          frames measured in the motion: subsampled when results arrive faster
          than frames, never counted twice. Under {FEW_FRAMES} frames, the count
          shows. 1.x: WebGL 2's TIME_ELAPSED query, from the frame's first
          command to its last. 2.0: WebGPU timestamp queries, the time any of
          its passes ran. They don't cover quite the same work, so no ratio is
          taken: the GPU-paced orbit's frame interval compares the engines.
          {gpuMeasured ? "" : " This run measured neither engine's."}
        </Typography>
        <Typography variant="caption-md" color="textSecondary" render={<dt />}>
          Frame interval
        </Typography>
        <Typography variant="caption-md" color="textSecondary" render={<dd />}>
          Between animation frames while orbiting, the same for both engines.{" "}
          {INTERVAL[scenario]}
        </Typography>
      </dl>
    </Section>
  );
}
