// Change points and alerts (docs/design/benchmark-analysis-and-experience.md, Detect), shared by the CLI and
// Dyno. A metric's run-to-run series (each run's median for one scene,
// scenario, configuration, device and configuration family) is split where its
// distribution changes, with E-Divisive means as MongoDB and Apache Otava
// use it: binary segmentation on the energy statistic, each split kept
// only when a permutation test finds it significant. A change becomes an
// alert when it is also large enough to matter (3% by default). Alerts
// are keyed by what changed and where, so their triage state (status,
// owner, note) survives new runs; that state lives beside the results.
import { summarize } from "./stats.mjs";
import { currentGpuTimerSummary } from "./gpuTimer.mjs";
import {
  deviceKeys,
  deviceName,
  familyOf,
  list,
  seriesIdOf,
} from "./series.mjs";

/** Deterministic pseudo-random numbers (alerts must be reproducible). */
function random(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * The split of `x` with the largest energy statistic (left: x[0..tau)),
 * scaled by the sample sizes; O(n²) with running sums of pairwise
 * distances inside the left part, the right part and the whole.
 */
function bestSplit(x, minSize) {
  const n = x.length;
  // within[t]: sum of |xi - xk| over i < k < t (left part x[0..t)).
  const within = new Float64Array(n + 1);
  for (let t = 1; t <= n; t++) {
    let add = 0;
    for (let i = 0; i < t - 1; i++) {
      add += Math.abs(x[i] - x[t - 1]);
    }
    within[t] = within[t - 1] + add;
  }
  // after[t]: the same over the right part x[t..n).
  const after = new Float64Array(n + 1);
  for (let t = n - 1; t >= 0; t--) {
    let add = 0;
    for (let k = t + 1; k < n; k++) {
      add += Math.abs(x[t] - x[k]);
    }
    after[t] = after[t + 1] + add;
  }
  const total = within[n];
  let best = { tau: -1, q: -Infinity };
  for (let tau = minSize; tau <= n - minSize; tau++) {
    const m = tau;
    const r = n - tau;
    const between = total - within[tau] - after[tau];
    const e =
      (2 / (m * r)) * between -
      (m > 1 ? within[tau] / ((m * (m - 1)) / 2) : 0) -
      (r > 1 ? after[tau] / ((r * (r - 1)) / 2) : 0);
    const q = ((m * r) / (m + r)) * e;
    if (q > best.q) {
      best = { tau, q };
    }
  }
  return best;
}

/**
 * Change points of a series: indices where a new segment starts, with
 * their permutation p-values.
 */
export function changePoints(
  values,
  { alpha = 0.05, minSize = 3, permutations = 199, seed = 1 } = {},
) {
  const next = random(seed);
  const out = [];
  const segment = (from, to) => {
    const x = values.slice(from, to);
    if (x.length < 2 * minSize) {
      return;
    }
    const best = bestSplit(x, minSize);
    if (best.tau < 0) {
      return;
    }
    let exceed = 0;
    const shuffled = x.slice();
    for (let p = 0; p < permutations; p++) {
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      if (bestSplit(shuffled, minSize).q >= best.q) {
        exceed++;
        // Already not significant: stop early.
        if ((exceed + 1) / (permutations + 1) >= alpha) {
          return;
        }
      }
    }
    const pValue = (exceed + 1) / (permutations + 1);
    if (pValue >= alpha) {
      return;
    }
    out.push({ index: from + best.tau, p: pValue });
    segment(from, from + best.tau);
    segment(from + best.tau, to);
  };
  segment(0, values.length);
  return out.sort((a, b) => a.index - b.index);
}

/**
 * Alerts from run summaries (oldest first): for every metric, scene and
 * scenario, configuration, device and configuration family with enough runs,
 * each significant change point whose medians differ by at least `minChange`.
 * A series is one device and one configuration family (series.mjs), so two
 * devices never share a control band or a change point, and a version change
 * the family ignores doesn't start a new series. Lower is better for every
 * metric, so up is a regression.
 *
 * An alert's id names its series. A series of runs from before devices
 * (no device record, no configuration key) keeps its older id, which ends in
 * the GPU (and its alias, only where two or more aliases share that GPU, so
 * their series don't share an id). A series from device records has the
 * device's alias and the family in its id instead of the GPU, so every alert
 * also carries `legacyId`, the id it had before devices, and `triageOf` finds
 * the triage saved under either.
 */
export function detectAlerts(
  summaries,
  metrics,
  { minChange = 0.03, minRuns = 6, ...options } = {},
) {
  const keys = deviceKeys(summaries);
  // The aliases of runs from before devices, by GPU: a GPU with two or more
  // has one series per alias, which need ids that differ.
  const legacyAliases = new Map();
  for (const stored of summaries) {
    if (!stored.device && !stored.seriesKey) {
      const names = legacyAliases.get(stored.hardware) ?? new Set();
      names.add(deviceName(stored));
      legacyAliases.set(stored.hardware, names);
    }
  }
  const series = new Map();
  for (const stored of summaries) {
    // GPU time only of the current timer: no step where the timer changed.
    const s = currentGpuTimerSummary(stored);
    const seriesId = seriesIdOf(stored, keys);
    for (const cell of s.scenes) {
      const scene =
        cell.scenario && cell.scenario !== "cold-orbit"
          ? `${cell.scene}|${cell.scenario}`
          : cell.scene;
      for (const metric of metrics) {
        const m = cell.metrics[metric];
        if (!m || !Number.isFinite(m.median)) {
          continue;
        }
        const key = `${metric}|${scene}|${cell.config}|${seriesId}`;
        if (!series.has(key)) {
          const legacy = !stored.device && !stored.seriesKey;
          series.set(key, {
            metric,
            scene,
            title:
              cell.scenario && cell.scenario !== "cold-orbit"
                ? `${cell.title} · ${cell.scenario}`
                : cell.title,
            config: cell.config,
            hardware: s.hardware,
            device: deviceName(stored),
            deviceKey: keys.get(stored),
            class: stored.device?.class,
            family: familyOf(stored),
            where: legacy
              ? (legacyAliases.get(stored.hardware)?.size ?? 0) > 1
                ? `${s.hardware}~${deviceName(stored)}`
                : s.hardware
              : `${deviceName(stored)}~${familyOf(stored).slice(0, 8)}`,
            points: [],
          });
        }
        series.get(key).points.push({ run: s, value: m.median });
      }
    }
  }
  const alerts = [];
  for (const entry of series.values()) {
    const points = entry.points.slice(-100);
    if (points.length < minRuns) {
      continue;
    }
    const values = points.map((p) => p.value);
    const cps = changePoints(values, options);
    const bounds = [0, ...cps.map((c) => c.index), values.length];
    cps.forEach((cp, k) => {
      const before = values.slice(bounds[k], cp.index);
      const after = values.slice(cp.index, bounds[k + 2]);
      const a = summarize(before)?.median;
      const b = summarize(after)?.median;
      if (!(a > 0) || b === undefined) {
        return;
      }
      const change = b / a;
      if (Math.abs(change - 1) < minChange) {
        return;
      }
      const last = points[cp.index - 1].run;
      const first = points[cp.index].run;
      const span = `${last.commit.slice(0, 12)}..${first.commit.slice(0, 12)}`;
      alerts.push({
        id: `${entry.metric}|${entry.scene}|${entry.config}|${entry.where}|${span}`,
        // The id before devices: the same change, named by the GPU alone.
        legacyId: `${entry.metric}|${entry.scene}|${entry.config}|${entry.hardware}|${span}`,
        metric: entry.metric,
        scene: entry.scene,
        title: entry.title,
        config: entry.config,
        hardware: entry.hardware,
        device: entry.device,
        deviceKey: entry.deviceKey,
        ...(entry.class ? { class: entry.class } : {}),
        family: entry.family,
        kind: change > 1 ? "regression" : "improvement",
        change,
        p: cp.p,
        before: { median: a, runs: before.length },
        after: { median: b, runs: after.length },
        range: {
          from: {
            commit: last.commit,
            subject: last.subject,
            date: last.date,
            run: last.name,
          },
          to: {
            commit: first.commit,
            subject: first.subject,
            date: first.date,
            run: first.name,
          },
        },
      });
    });
  }
  return alerts.sort((x, y) => y.range.to.date.localeCompare(x.range.to.date));
}

/**
 * The triage entry that applies to an alert: the one saved under its id,
 * else the one saved under its id from before devices. New triage is saved
 * under `alert.id`.
 */
export function triageOf(triage, alert) {
  return triage[alert.id] ?? (alert.legacyId ? triage[alert.legacyId] : undefined);
}

/**
 * Alerts grouped into the changes they are, like Perfherder's alert
 * summaries: one change (metric, direction, configuration, commit range)
 * across the scenes it shows in is one group, and a change that moved two
 * devices over one commit range is one group naming both. Triage applies to
 * the whole group.
 *
 * Two devices measure different commits, so their ranges rarely match
 * exactly: alerts of different devices join when their ranges overlap in
 * time (the first commit's date to the last commit's), and a group never
 * holds two alerts of one device over different ranges. Returns { key,
 * alerts, lead, devices }, `devices` being the device names in the group,
 * the lead alert's device first.
 */
export function groupAlerts(list_) {
  // The same device, the same exact range: the scenes of one change.
  const exact = new Map();
  for (const a of list_) {
    const key = `${a.metric}|${a.kind}|${a.config}|${a.deviceKey ?? a.hardware}|${a.family ?? "-"}|${a.range.from.commit}|${a.range.to.commit}`;
    exact.set(key, [...(exact.get(key) ?? []), a]);
  }
  const parts = [...exact].map(([key, alerts]) => {
    const sorted = [...alerts].sort(
      (x, y) => Math.abs(y.change - 1) - Math.abs(x.change - 1),
    );
    return { key, alerts: sorted, lead: sorted[0] };
  });
  const window = (p) => ({
    from: p.lead.range.from.date,
    to: p.lead.range.to.date,
  });
  const clusters = [];
  for (const part of parts.sort((x, y) =>
    y.lead.range.to.date.localeCompare(x.lead.range.to.date),
  )) {
    const w = window(part);
    const home = clusters.find(
      (c) =>
        c.metric === part.lead.metric &&
        c.kind === part.lead.kind &&
        c.config === part.lead.config &&
        !c.devices.has(part.lead.deviceKey ?? part.lead.hardware) &&
        c.from <= w.to &&
        w.from <= c.to,
    );
    if (home) {
      home.parts.push(part);
      home.devices.add(part.lead.deviceKey ?? part.lead.hardware);
      home.from = home.from < w.from ? home.from : w.from;
      home.to = home.to > w.to ? home.to : w.to;
    } else {
      clusters.push({
        metric: part.lead.metric,
        kind: part.lead.kind,
        config: part.lead.config,
        devices: new Set([part.lead.deviceKey ?? part.lead.hardware]),
        from: w.from,
        to: w.to,
        parts: [part],
      });
    }
  }
  return clusters.map(({ parts: members }) => {
    const alerts = members
      .flatMap((m) => m.alerts)
      .sort((x, y) => Math.abs(y.change - 1) - Math.abs(x.change - 1));
    const lead = alerts[0];
    const devices = [
      ...new Set([
        lead.device,
        ...members.map((m) => m.lead.device),
      ]),
    ].filter(Boolean);
    return {
      // The lead's own exact key, so a group keeps its key while its
      // device count grows.
      key: members.find((m) => m.alerts.includes(lead)).key,
      alerts,
      lead,
      devices,
    };
  });
}

/**
 * Where a group's change shows, in words: "on laptop-a and desktop-b (2 of
 * 3 devices; not on laptop-c)". `measuring` lists every device that measured
 * the same configuration (its aliases); without it, only the devices that
 * alerted.
 */
export function describeDevices(devices, measuring = devices) {
  const all = [...new Set([...measuring, ...devices])];
  const where = `on ${list(devices)}`;
  if (all.length < 2) {
    return devices.length ? where : "";
  }
  const rest = all.filter((d) => !devices.includes(d));
  return `${where} (${devices.length} of ${all.length} devices${rest.length ? `; not on ${list(rest)}` : ""})`;
}

/** Metrics watched for alerts (lower is better for each). */
export const ALERT_METRICS = [
  "cpuP50",
  "gpuP50",
  "frameP95",
  "frameP999",
  "over100",
  "firstContentMs",
  // A Dyno page's cold start (coldStart.mjs).
  "firstFrameMs",
  "settleMs",
  "requests",
  "bytes",
  "heapBytes",
  "bufferBytes",
];

/** Triage states, in queue order. */
export const ALERT_STATES = [
  "new",
  "acknowledged",
  "expected",
  "invalid",
  "fixed",
];
