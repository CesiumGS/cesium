import {
  Badge,
  Button,
  Card,
  CardActionArea,
  CardContent,
  CardHeader,
  CircularProgress,
  Link as MuiLink,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import { svgChartLine } from "@stratakit/icons/chart-line";
import { Icon } from "@stratakit/mui";
import { svgArrowLeft } from "@stratakit/icons/arrow-left";
import { getRouteApi, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ALERT_METRICS, detectAlerts } from "../changepoints.mjs";
import { lineChart } from "../charts.mjs";
import { waterfall } from "../diagnose.mjs";
import {
  catalog,
  type Cell,
  cellKey,
  cellTitle,
  full,
  type Json,
  metricInfo,
  type Summary,
  when,
} from "../data.ts";
import type { Dataset, Scene } from "../schema.ts";
import { engineLabel, engineOf } from "../engines.mjs";
import {
  ALL,
  deviceKeys,
  deviceName,
  facetOptions,
  type Facets,
  NO_FACETS,
  passesFacets,
  seriesOf,
} from "../series.mjs";
import { FacetChoices } from "./FacetChoices.tsx";
import {
  Chart,
  Empty,
  formatChange,
  Page,
  Section,
  useRuns,
  useStored,
} from "./common.tsx";
import "./scenes.css";

/** Dash patterns that tell one device's lines from another's. */
const DASHES = [undefined, "6 3", "2 3", "8 3 2 3"];

/** The live view, loaded with its engines only when a scene's page opens. */
const LiveView = lazy(() =>
  import("./Explorer.tsx").then((m) => ({ default: m.LiveView })),
);

/**
 * Dyno's scenes (DESIGN.md: Scenes), after Strava segments: the catalog
 * as cards with each scene's best results per engine, and a page per
 * scene (and scenario) with its best results per configuration, history,
 * the changes that moved it, the filmstrip over time, and its content
 * and licenses.
 */

const sceneRoute = getRouteApi("/_runs/scenes/$scene");

/** Metrics a scene's page shows (lower is better for each). */
const BEST = [
  "cpuP50",
  "settleMs",
  "frameP95",
  "bytes",
  "heapBytes",
  "bufferBytes",
];

/** What a metric's change measures, when "faster" doesn't fit. */
const NOUN: Record<string, string> = {
  over100: "hitches",
  requests: "requests",
  bytes: "data",
  heapBytes: "memory",
  bufferBytes: "memory",
};

/** Catalog groups (docs/design/benchmark-suite.md, "Catalog (initial)"), in the order the catalog lists them. */
const GROUPS: Array<[Scene["group"], string, string?]> = [
  ["A", "Classic Cesium content", "What 1.x users load today."],
  ["B", "Large public datasets"],
  ["C", "2.0's architecture", "Content aimed at what 2.0 does differently."],
];

interface Entry {
  title: string;
  scene: string;
  cells: Array<{ s: Summary; c: Cell }>;
  /** `deviceKeys` of every run: a device's results are never mixed with another's. */
  keys: Map<Summary, string>;
}

/** Every scene and scenario that has run, plus catalog scenes that haven't. */
function useEntries(): Map<string, Entry> {
  const { summaries } = useRuns();
  return useMemo(() => {
    const map = new Map<string, Entry>();
    const keys = deviceKeys(summaries);
    for (const s of summaries) {
      for (const c of s.scenes) {
        const key = cellKey(c);
        if (!map.has(key)) {
          map.set(key, {
            title: cellTitle(c),
            scene: c.scene,
            cells: [],
            keys,
          });
        }
        map.get(key)!.cells.push({ s, c });
      }
    }
    for (const scene of catalog.scenes) {
      if (!map.has(scene.id)) {
        map.set(scene.id, {
          title: scene.title,
          scene: scene.id,
          cells: [],
          keys,
        });
      }
    }
    return map;
  }, [summaries]);
}

// ------------------------------------------------------------ formatting

/** Configurations in palette order: 1.x first, then 2.0. */
const byEngine = (configs: string[]) =>
  [...configs].sort(
    (a, b) =>
      Number(engineOf(a) === "2.0") - Number(engineOf(b) === "2.0") ||
      a.localeCompare(b),
  );

/**
 * Series colors that keep the validated engine colors: each engine's
 * main configuration ("1.x", "2.0", or its first) gets the engine's color
 * (1.x blue, 2.0 orange); other configurations take the next slots.
 */
function seriesColors(configs: string[]): Map<string, string> {
  const colors = new Map<string, string>();
  for (const [engine, slot] of [
    ["1.x", 1],
    ["2.0", 2],
  ] as const) {
    const main =
      configs.find((c) => c === engine) ??
      configs.find((c) => engineOf(c) === engine);
    if (main) {
      colors.set(main, `var(--series-${slot})`);
    }
  }
  let next = 3;
  for (const c of configs) {
    if (!colors.has(c)) {
      colors.set(c, `var(--series-${Math.min(4, next++)})`);
    }
  }
  return colors;
}

/** A value in its unit, with no more precision than the noise. */
function formatValue(v: number, unit: string, scale: number): string {
  const x = v / scale;
  const digits = x < 1 ? 2 : x < 10 ? 1 : 0;
  return `${x.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}
const day = (s: Summary) =>
  new Date(s.date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const short = (commit: string) => commit.slice(0, 7);

// ------------------------------------------------------------ catalog

export function Scenes() {
  const { summaries } = useRuns();
  const entries = useEntries();
  const scenes = new Map(catalog.scenes.map((s) => [s.id, s]));
  const grouped = GROUPS.map(([group, title, description]) => ({
    group,
    title,
    description,
    entries: [...entries].filter(
      ([, e]) => (scenes.get(e.scene)?.group ?? "A") === group,
    ),
  })).filter((g) => g.entries.length);
  return (
    <Page
      className="scenes-page"
      title="Scenes"
      description="Every scene in the catalog, with its best results in each engine."
      help={
        <>
          <p>
            A scene is catalog content with a camera path. Each card shows the
            best median CPU time per frame and time to settle each engine has
            reached on it, over all runs and configurations.
          </p>
          <p>
            Open a scene for its history, best results per configuration,
            filmstrip over time and the changes that moved it.
          </p>
        </>
      }
    >
      {!summaries.length && (
        <div className="scenes-empty">
          <Empty title="No runs yet.">
            Run the suite to fill these in:{" "}
            <code>node bench/suite/cli.mjs run</code>
          </Empty>
        </div>
      )}
      {grouped.map((g) => (
        <Section key={g.group} title={g.title} description={g.description}>
          <div className="scenes-grid">
            {g.entries.map(([key, entry]) => (
              <SceneCard key={key} sceneKey={key} entry={entry} />
            ))}
          </div>
        </Section>
      ))}
    </Page>
  );
}

/**
 * Each engine's best (lowest) median of a metric over the cells given: one
 * device's, so a figure from one device is never set against another's.
 */
function bestByEngine(cells: Entry["cells"], metric: string) {
  const best = new Map<
    "1.x" | "2.0",
    { v: number; s: Summary; config: string }
  >();
  for (const { s, c } of cells) {
    const m = c.metrics[metric];
    const engine = engineOf(c.config);
    const top = best.get(engine);
    if (m && Number.isFinite(m.median) && (!top || m.median < top.v)) {
      best.set(engine, { v: m.median, s, config: c.config });
    }
  }
  return best;
}

function SceneCard({ sceneKey, entry }: { sceneKey: string; entry: Entry }) {
  const runs = [...new Set(entry.cells.map((x) => x.s))];
  const last = runs.at(-1);
  // The card shows the device of the newest run; its page has the others.
  const home = last ? entry.keys.get(last) : undefined;
  const several = new Set(runs.map((s) => entry.keys.get(s))).size > 1;
  const own = entry.cells.filter((x) => entry.keys.get(x.s) === home);
  const cpu = bestByEngine(own, "cpuP50");
  const settle = bestByEngine(own, "settleMs");
  const engines = (["1.x", "2.0"] as const).filter(
    (e) => cpu.has(e) || settle.has(e),
  );
  const ratio =
    cpu.get("1.x") && cpu.get("2.0")
      ? cpu.get("2.0")!.v / cpu.get("1.x")!.v
      : undefined;
  const change = formatChange(ratio);
  const cell = (
    best: ReturnType<typeof bestByEngine>,
    engine: "1.x" | "2.0",
    unit: string,
    scale: number,
  ) => {
    const top = best.get(engine);
    return top ? (
      <Tooltip
        title={`${engineLabel(top.config)} · ${when(top.s)} · ${short(top.s.commit)}`}
      >
        <span>{formatValue(top.v, unit, scale)}</span>
      </Tooltip>
    ) : (
      "–"
    );
  };
  return (
    <Card className="scenes-card">
      <CardHeader
        title={
          <CardActionArea
            render={<Link to="/scenes/$scene" params={{ scene: sceneKey }} />}
            nativeButton={false}
          >
            {entry.title}
          </CardActionArea>
        }
        subheader={
          last
            ? `${runs.length} ${runs.length === 1 ? "run" : "runs"} · last ${day(last)}${several ? ` · best results on ${deviceName(last)}` : ""}`
            : "Not run yet"
        }
        slotProps={{
          title: { variant: "subtitle-md", render: <h3 /> },
          subheader: { variant: "body-sm", color: "textSecondary" },
        }}
      />
      {engines.length > 0 && (
        <CardContent className="scenes-card-content">
          <Table size="small" className="scenes-card-table">
            <TableHead>
              <TableRow>
                <TableCell>Engine</TableCell>
                <TableCell align="right">CPU / frame</TableCell>
                <TableCell align="right">Settled</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {engines.map((engine) => (
                <TableRow key={engine} hover={false}>
                  <TableCell>
                    <span
                      className={`engine-key engine-${engine === "1.x" ? "1x" : "2"}`}
                    />
                    {engine}
                  </TableCell>
                  <TableCell align="right" className="num">
                    {cell(cpu, engine, "ms", 1)}
                  </TableCell>
                  <TableCell align="right" className="num">
                    {cell(settle, engine, "s", 1000)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {ratio !== undefined && (
            <Tooltip title={`2.0 / 1.x CPU per frame: ${ratio.toFixed(2)}`}>
              <Typography
                variant="body-sm"
                render={<p />}
                className="scenes-card-verdict"
              >
                2.0 is <span className={change.tone}>{change.text}</span> per
                frame
              </Typography>
            </Tooltip>
          )}
        </CardContent>
      )}
    </Card>
  );
}

// ------------------------------------------------------------ a scene's page

/** One run's settled frames for the filmstrip, per configuration. */
interface FilmRun {
  run: Summary;
  frames: Array<{ config: string; src: string; flip?: number }>;
}

export function ScenePage() {
  const { scene: key } = sceneRoute.useParams();
  const entries = useEntries();
  const entry = entries.get(key);
  if (!entry) {
    return (
      <Page
        className="scene-detail"
        title="Scene not found"
        back={<BackToScenes />}
      >
        <Empty title={`No scene “${key}”.`}>
          It is not in the catalog and no run measured it.{" "}
          <MuiLink render={<Link to="/scenes" />}>See all scenes</MuiLink>.
        </Empty>
      </Page>
    );
  }
  return <SceneDetail key={key} sceneKey={key} entry={entry} />;
}

function BackToScenes() {
  return (
    <MuiLink render={<Link to="/scenes" />} className="back-link">
      <Icon href={svgArrowLeft} />
      Scenes
    </MuiLink>
  );
}

function SceneDetail({
  sceneKey: key,
  entry,
}: {
  sceneKey: string;
  entry: Entry;
}) {
  const { summaries } = useRuns();
  const scene = catalog.scenes.find((s) => s.id === entry.scene);
  const datasets = scene
    ? [
        ...(typeof scene.globe === "object" ? [scene.globe.terrain] : []),
        ...(scene.imagery ? [scene.imagery] : []),
        ...scene.layers.map((l) => l.dataset),
      ]
        .map((id) => catalog.datasets.find((d) => d.id === id))
        .filter((d): d is Dataset => !!d)
    : [];
  // Device, hardware class and configuration facets (CS-738). With several
  // devices the page starts on the newest run's: one device's results, and
  // "All devices" draws one line each, never a combined one.
  const everyRun = useMemo(
    () => [...new Set(entry.cells.map((x) => x.s))],
    [entry],
  );
  const options = useMemo(
    () => facetOptions(everyRun, entry.keys),
    [everyRun, entry.keys],
  );
  const [stored, setStored] = useStored<Partial<Facets> | null>(
    "dyno.scene.facets",
    null,
  );
  const facets = useMemo<Partial<Facets>>(() => {
    const home = everyRun.length ? entry.keys.get(everyRun.at(-1)!) : undefined;
    const given =
      stored ??
      (options.device.length > 1 && home ? { device: home } : NO_FACETS);
    return Object.fromEntries(
      Object.entries({ ...NO_FACETS, ...given }).map(([k, v]) => [
        k,
        v === ALL || options[k as keyof Facets]?.some(([o]) => o === v)
          ? v
          : ALL,
      ]),
    );
  }, [stored, options, everyRun, entry.keys]);
  const runs = useMemo(
    () => everyRun.filter((s) => passesFacets(s, facets, entry.keys)),
    [everyRun, facets, entry.keys],
  );
  const cells = useMemo(
    () => entry.cells.filter((x) => runs.includes(x.s)),
    [entry, runs],
  );
  const lines = useMemo(() => seriesOf(runs, entry.keys), [runs, entry.keys]);
  const configs = useMemo(
    () => byEngine([...new Set(cells.map((x) => x.c.config))]),
    [cells],
  );
  const colors = useMemo(() => seriesColors(configs), [configs]);

  // Best results per series and configuration (lowest median), with when:
  // a column is one device's (and one configuration family's), never a mix.
  const columns = lines.flatMap((one) =>
    configs
      .filter((config) =>
        cells.some((x) => x.c.config === config && one.runs.includes(x.s)),
      )
      .map((config) => ({ one, config })),
  );
  const best = BEST.map((metric) => {
    const [, name, unit, scale] = metricInfo(metric);
    const tops = columns.map(({ one, config }) => {
      let top: { v: number; s: Summary } | undefined;
      for (const x of cells) {
        const m = x.c.metrics[metric];
        if (
          x.c.config === config &&
          one.runs.includes(x.s) &&
          m &&
          (!top || m.median < top.v)
        ) {
          top = { v: m.median, s: x.s };
        }
      }
      return top;
    });
    return { metric, name, unit, scale, tops };
  });

  // History per metric, one line per configuration.
  const charts = useMemo(() => {
    const xNames = runs.map(
      (s) =>
        `${when(s)} · ${short(s.commit)}${s.note || s.subject ? ` · ${s.note || s.subject}` : ""}`,
    );
    return BEST.map((metric) => {
      const [, name, unit, scale] = metricInfo(metric);
      const metricOf = (s: Summary, config: string) =>
        s.scenes.find((x) => cellKey(x) === key && x.config === config)
          ?.metrics[metric];
      return {
        metric,
        html: lineChart({
          title: sentence(name),
          xLabel: "run",
          unit,
          xNames,
          series: columns.map(({ one, config }) => {
            const mine = runs.flatMap((s, j) =>
              one.runs.includes(s) ? [[s, j] as const] : [],
            );
            return {
              label: `${engineLabel(config)}${lines.length > 1 ? ` · ${one.label}` : ""}`,
              color: colors.get(config)!,
              // A device's line is dashed differently from the others'.
              dash: DASHES[lines.indexOf(one) % DASHES.length],
              points: mine.map(([s, j]) => {
                const m = metricOf(s, config);
                return [j, m ? m.median / scale : null] as [
                  number,
                  number | null,
                ];
              }),
              band: mine.flatMap(([s, j]) => {
                const m = metricOf(s, config);
                return m && Number.isFinite(m.low)
                  ? [[j, m.low / scale, m.high / scale]]
                  : [];
              }),
            };
          }),
          width: 520,
          height: 160,
        }),
      };
    });
  }, [key, runs, columns, configs, colors, lines]);

  // The changes that moved this scene.
  const moved = useMemo(
    () =>
      detectAlerts(
        summaries.filter((s) => runs.includes(s)),
        ALERT_METRICS,
      ).filter((a) => a.scene === key),
    [summaries, runs, key],
  );

  // The newest runs' full results (12 at most), for the filmstrip over
  // time and the latest request waterfall.
  const scenario = key.includes("|") ? key.split("|")[1]! : "cold-orbit";
  const [loaded, setLoaded] =
    useState<Array<{ run: Summary; results: Json }>>();
  useEffect(() => {
    let canceled = false;
    void Promise.all(
      [...runs]
        .reverse()
        .slice(0, 12)
        .map(async (run) => {
          try {
            return { run, results: await full(run.name) };
          } catch {
            return undefined;
          }
        }),
    ).then((list) => {
      if (!canceled) {
        setLoaded(list.filter((x) => !!x));
      }
    });
    return () => {
      canceled = true;
    };
  }, [runs]);

  // Filmstrip over time: each run's settled view after the orbit, per
  // configuration (runs that captured one), newest first.
  const film = useMemo(
    () =>
      loaded?.flatMap(({ run, results }): FilmRun[] => {
        const strip = (results.filmstrips ?? []).find(
          (f: Json) =>
            f.scene === entry.scene &&
            (f.scenario ?? "cold-orbit") === scenario &&
            f.moment === "end",
        );
        if (!strip || !results.assets) {
          return [];
        }
        return [
          {
            run,
            frames: byEngine(Object.keys(strip.images)).map((config) => ({
              config,
              src: results.assets + strip.images[config],
              flip: strip.flip?.[config]?.mean as number | undefined,
            })),
          },
        ];
      }),
    [loaded, entry, scenario],
  );

  // Requests: the newest run that recorded a waterfall for this scene.
  const requests = useMemo(() => {
    for (const { run, results } of loaded ?? []) {
      const sceneRuns = (results.runs ?? []).filter(
        (r: Json) =>
          r.scene === entry.scene &&
          (r.scenario ?? "cold-orbit") === scenario &&
          r.waterfall?.length,
      );
      if (sceneRuns.length) {
        const ids = byEngine([
          ...new Set<string>(sceneRuns.map((r: Json) => r.config)),
        ]);
        return {
          run,
          html: waterfall({
            runs: sceneRuns,
            configs: ids,
            color: (c) => colors.get(c) ?? "var(--series-4)",
          }),
        };
      }
    }
    return undefined;
  }, [loaded, entry, scenario, colors]);

  const runCommand = `node bench/suite/cli.mjs run --scenes ${entry.scene}`;
  const facts = scene
    ? [
        `Group ${scene.group}`,
        scene.globe === "none"
          ? "no globe"
          : typeof scene.globe === "object"
            ? "terrain"
            : "ellipsoid",
        scene.camera.kind === "orbit"
          ? "orbit camera"
          : scene.camera.kind === "flight"
            ? "1.x flyTo flight"
            : "recorded camera path",
      ].join(" · ")
    : undefined;

  return (
    <Page
      className="scene-detail"
      back={<BackToScenes />}
      title={entry.title}
      description={scene?.description ?? facts}
      toolbar={
        options.device.length > 1 ||
        options.hardwareClass.length > 1 ||
        columns.length > configs.length ? (
          <FacetChoices
            options={options}
            facets={facets}
            onChange={setStored}
          />
        ) : undefined
      }
      actions={
        <>
          <Button
            variant="outlined"
            render={<Link to="/trends" search={{ scene: key }} />}
            nativeButton={false}
            startIcon={<Icon href={svgChartLine} />}
          >
            Open in trends
          </Button>
        </>
      }
      help={
        <>
          <p>
            {facts}. {runs.length} {runs.length === 1 ? "run has" : "runs have"}{" "}
            measured it.
          </p>
          {scene?.render && (
            <p>
              Render settings over the catalog's:{" "}
              <code>{JSON.stringify(scene.render)}</code>
            </p>
          )}
          <p>
            Best results are each configuration's lowest median over all runs.
            Change points need about six runs on the same device. Several
            devices' results are never combined: the page shows one device, or
            one line each.
          </p>
        </>
      }
    >
      {scene && (
        <Suspense
          fallback={
            <div className="section scene-live-pending" role="status">
              <CircularProgress size={16} />
              <Typography variant="body-sm">Starting the live view…</Typography>
            </div>
          }
        >
          <LiveView sceneId={entry.scene} />
        </Suspense>
      )}

      {datasets.length > 0 && (
        <Section title="Content and licenses">
          <div className="table-scroll">
            <Table size="small" className="content-table">
              <TableHead>
                <TableRow>
                  <TableCell>Dataset</TableCell>
                  <TableCell>Kind</TableCell>
                  <TableCell>License</TableCell>
                  <TableCell>Use</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {datasets.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell render={<th scope="row" />}>{d.title}</TableCell>
                    <TableCell>{KIND[d.kind]}</TableCell>
                    <TableCell>
                      {d.license.source ? (
                        <MuiLink
                          href={d.license.source}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {d.license.name}
                        </MuiLink>
                      ) : (
                        d.license.name
                      )}
                    </TableCell>
                    <TableCell>
                      <Tooltip title={d.license.notes ?? ""}>
                        <Badge
                          variant="inline"
                          size="small"
                          type="muted"
                          color={
                            d.license.status === "stream-only"
                              ? "secondary"
                              : "success"
                          }
                          badgeContent={LICENSE[d.license.status]}
                        />
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Section>
      )}

      {!runs.length ? (
        <div className="section">
          <Empty title="Not run yet.">
            Run the suite with this scene: <code>{runCommand}</code>
          </Empty>
        </div>
      ) : (
        <>
          <Section
            title="Best results"
            description={
              lines.length > 1
                ? "Each configuration's lowest median over all runs, per device, and when it got there. Devices are never compared with each other."
                : "Each configuration's lowest median over all runs, and when it got there."
            }
          >
            <div className="table-scroll">
              <Table size="small" className="best">
                <TableHead>
                  <TableRow>
                    <TableCell>Metric</TableCell>
                    {columns.map(({ one, config: c }) => (
                      <TableCell key={`${one.id} ${c}`} align="right">
                        <span
                          className="series-key"
                          style={{ background: colors.get(c) }}
                        />
                        {engineLabel(c)}
                        {lines.length > 1 && (
                          <span className="best-when">{one.label}</span>
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {best.map(({ metric, name, unit, scale, tops }) => (
                    <TableRow key={metric}>
                      <TableCell render={<th scope="row" />}>
                        {sentence(name)}
                      </TableCell>
                      {tops.map((top, i) => (
                        <TableCell
                          key={`${columns[i]!.one.id} ${columns[i]!.config}`}
                          align="right"
                          className="num"
                        >
                          {top ? (
                            <>
                              {formatValue(top.v, unit, scale)}
                              <Tooltip title={top.s.date}>
                                <span className="best-when">
                                  {day(top.s)} · {short(top.s.commit)}
                                </span>
                              </Tooltip>
                            </>
                          ) : (
                            "–"
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Section>

          <Section
            title="History"
            description="Median per run, with its interval."
          >
            <div className="scene-detail-charts">
              {charts.map((c) => (
                <Chart key={c.metric} html={c.html} />
              ))}
            </div>
          </Section>

          <Section title="Changes that moved it">
            {moved.length ? (
              <ul className="moved">
                {moved.map((a) => {
                  const [, name] = metricInfo(a.metric) ?? [a.metric, a.metric];
                  const change = formatChange(a.change, {
                    noun: NOUN[a.metric],
                  });
                  return (
                    <li key={a.id}>
                      <Badge
                        variant="inline"
                        color={a.kind === "regression" ? "error" : "success"}
                        badgeContent={
                          a.kind === "regression" ? "Regression" : "Improvement"
                        }
                      />
                      <span>
                        {sentence(name)}{" "}
                        <Tooltip
                          title={`after / before: ${a.change.toFixed(2)}`}
                        >
                          <span className={change.tone}>{change.text}</span>
                        </Tooltip>{" "}
                        in {engineLabel(a.config)}
                        {lines.length > 1 ? ` on ${a.device}` : ""}, between{" "}
                        <code>{short(a.range.from.commit)}</code> and{" "}
                        <code>{short(a.range.to.commit)}</code>
                        {a.range.to.subject ? ` (${a.range.to.subject})` : ""}
                      </span>
                      <MuiLink
                        render={
                          <Link
                            to="/compare"
                            search={{ a: a.range.from.run, b: a.range.to.run }}
                          />
                        }
                      >
                        Compare runs
                      </MuiLink>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Typography
                variant="body-md"
                color="textSecondary"
                render={<p />}
                className="quiet"
              >
                No change points yet. They need about six runs of this scene on
                the same device.
              </Typography>
            )}
          </Section>

          <Section
            title="Requests"
            description={
              requests
                ? `Every content request of the newest run that recorded them (${when(requests.run)}), per engine: when it started, waited and finished.`
                : "Every content request of a run, per engine."
            }
            actions={
              requests ? (
                <Button
                  variant="outlined"
                  size="small"
                  nativeButton={false}
                  render={
                    <Link to="/runs/$run" params={{ run: requests.run.name }} />
                  }
                >
                  Open that run
                </Button>
              ) : undefined
            }
          >
            {loaded === undefined ? (
              <div className="loading" role="status">
                <CircularProgress size={16} />
                <Typography variant="body-md" color="textSecondary">
                  Loading requests…
                </Typography>
              </div>
            ) : requests ? (
              <Chart html={requests.html} />
            ) : (
              <Typography
                variant="body-sm"
                color="textSecondary"
                render={<p />}
                className="quiet"
              >
                No recent run recorded requests for this scene. Each run records
                them for its first repetition.
              </Typography>
            )}
          </Section>

          <Section
            title="Filmstrip over time"
            description="The settled view after the camera path, per run, newest first."
          >
            {film === undefined ? (
              <div className="loading" role="status">
                <CircularProgress size={16} />
                <Typography variant="body-md" color="textSecondary">
                  Loading frames…
                </Typography>
              </div>
            ) : film.length ? (
              <div className="filmstrip">
                {film.map(({ run, frames }) => (
                  <div className="filmstrip-run" key={run.name}>
                    <Tooltip title={run.date}>
                      <MuiLink
                        render={
                          <Link to="/runs/$run" params={{ run: run.name }} />
                        }
                        className="filmstrip-run-link"
                      >
                        {when(run)} · {short(run.commit)}
                        {run.note ? ` · ${run.note}` : ""}
                      </MuiLink>
                    </Tooltip>
                    <div className="filmstrip-frames">
                      {frames.map((f) => (
                        <figure key={f.config}>
                          <img
                            loading="lazy"
                            src={f.src}
                            alt={`${engineLabel(f.config)}, ${when(run)}`}
                          />
                          <figcaption>
                            <span>{engineLabel(f.config)}</span>
                            {f.flip !== undefined && (
                              <Tooltip title="FLIP difference from the baseline's frame (0 identical, 1 completely different)">
                                <span className="num">
                                  FLIP {f.flip.toFixed(3)}
                                </span>
                              </Tooltip>
                            )}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Typography
                variant="body-md"
                color="textSecondary"
                render={<p />}
                className="quiet"
              >
                No captured frames yet. Runs capture them since r33.
              </Typography>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}

const KIND: Record<Dataset["kind"], string> = {
  "3dtiles": "3D Tiles",
  terrain: "Terrain",
  imagery: "Imagery",
  gltf: "glTF",
};
const LICENSE: Record<Dataset["license"]["status"], string> = {
  redistributable: "Redistributable",
  "stream-only": "Stream only",
  "commercial-ok": "Commercial use",
};
