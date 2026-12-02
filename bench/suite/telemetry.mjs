// Hardware conditions during benchmark runs (docs/design/benchmark-suite.md, "Measurement and statistics"): clocks,
// temperatures, power and throttling, sampled while the suite runs, so 1.x
// and 2.0 are compared under the same conditions or the report says they
// were not. Timings are not "corrected" by clock (the relation isn't
// linear); conditions are controlled (cooldown before each run) and
// recorded (per run), and runs under different conditions are flagged.
//
// GPU: nvidia-smi where present (other vendors: unavailable for now).
// CPU: Windows "% Processor Performance" (effective speed relative to
// nominal; above 100 is turbo). No machine names are recorded.
import { execFileSync, spawn } from "node:child_process";
import { loadavg, platform } from "node:os";
import process from "node:process";
import { ownNames, scrub } from "./devices.mjs";

/** nvidia-smi `clocks_event_reasons` bits that mean slowed down. */
const SLOWDOWN = {
  0x4: "software power cap",
  0x8: "hardware slowdown",
  0x20: "software thermal slowdown",
  0x40: "hardware thermal slowdown",
  0x80: "hardware power brake",
};

function tryExec(file, args) {
  try {
    return execFileSync(file, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * The highest thread priority macOS gives background work: Darwin's
 * MAXPRI_THROTTLE. Threads at background quality of service, and threads
 * the system throttles, run at or below it (`ps` shows `PRI 4`); utility
 * and everything above run higher (CS-1179).
 */
export const BACKGROUND_PRIORITY = 4;

/** Runs a command whose output can be large (`ps -M -A`: thousands of threads). */
function tryExecLarge(file, args) {
  try {
    return execFileSync(file, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return undefined;
  }
}

// One thread in `ps -M -A`'s default columns (USER PID TT %CPU STAT PRI
// STIME UTIME COMMAND). A thread's own line has no USER, TT or COMMAND, so
// it is matched from %CPU to UTIME, which every line has: %CPU, a STAT
// that starts with a capital letter, PRI with its policy letter, two times.
const THREAD =
  /\s(\d+(?:\.\d+)?)\s+[A-Z][A-Za-z<>+]*\s+(\d+)[A-Z]?\s+\d+:\d+(?:\.\d+)?\s+\d+:\d+(?:\.\d+)?/;

// A process's own line in `ps -M -A`: USER PID TT %CPU STAT PRI STIME UTIME
// COMMAND, starting in column 0. The thread lines under it start with
// spaces. The command is the full path and arguments.
const PROCESS =
  /^(\S+)\s+(\d+)\s+\S+\s+\d+(?:\.\d+)?\s+[A-Z][A-Za-z<>+]*\s+\d+[A-Z]?\s+\d+:\d+(?:\.\d+)?\s+\d+:\d+(?:\.\d+)?\s+(.*)$/;

/**
 * The macOS system daemons that do preemptible work (CS-1721): Photos and
 * media analysis, and Spotlight's indexing. macOS runs them whenever the
 * machine is idle and takes the cores back for foreground work, so their
 * CPU isn't load a measurement competes with. A short list by program
 * name, matched only on a program in the system's own folders (so a build
 * of ours that happens to share a name still counts).
 *
 * Why a list: the process's quality of service, its clamp to the
 * efficiency cores and its taskpolicy need `taskinfo` or `proc_pidinfo`
 * on another process's task, which `taskinfo` refuses without root, and
 * `ps` shows none of them. launchd's own `ProcessType` for these daemons
 * is inconsistent (`mediaanalysisd` Adaptive, `photoanalysisd` and `mds`
 * Interactive). Their threads' priority varies with what they do:
 * `mediaanalysisd` ran at 31 (default), the same as foreground work, for
 * two hours in the incident behind CS-1721, and at 20 (utility) when read
 * later. The name is the one signal that doesn't move.
 */
export const PREEMPTIBLE_DAEMONS = [
  "mediaanalysisd",
  "photoanalysisd",
  "corespotlightd",
  "spotlightknowledged",
  "mds",
  "mds_stores",
  "mdworker",
  "mdworker_shared",
];

/** The system's own folders: where a preemptible daemon's program lives. */
const SYSTEM_FOLDERS = ["/System/", "/usr/libexec/", "/usr/sbin/"];

/**
 * The name of a preemptible system daemon whose command this is, else
 * undefined. The program is the command's first word, and must be in a
 * system folder.
 */
export function preemptibleDaemon(command) {
  const program = /^(\/\S*)/.exec(command ?? "")?.[1];
  if (!program || !SYSTEM_FOLDERS.some((f) => program.startsWith(f))) {
    return undefined;
  }
  const name = program.slice(program.lastIndexOf("/") + 1);
  return PREEMPTIBLE_DAEMONS.includes(name) ? name : undefined;
}

/**
 * Splits `ps -M -A` output into foreground, preemptible and background
 * CPU, in cores: each thread's %CPU (the scheduler's decaying average over
 * the last few seconds) summed by whether its priority is above
 * BACKGROUND_PRIORITY. Every thread of a preemptible system daemon
 * (PREEMPTIBLE_DAEMONS) counts as preemptible, at any priority: in neither
 * the foreground nor the background bar (CS-1721; the background half is
 * the owner's, 2026-12-02, CS-1724). Any other thread at or below
 * BACKGROUND_PRIORITY is background (CS-1179). `preemptible` lists the
 * daemons' processes, largest first, with their cores. Undefined when no
 * thread line is found.
 */
export function parseThreadPriorities(text) {
  let foreground = 0;
  let background = 0;
  let preemptible = 0;
  let threads = 0;
  let daemon; // the current process's entry, when it is a preemptible daemon
  const processes = [];
  for (const line of (text ?? "").split("\n")) {
    const p = PROCESS.exec(line);
    if (p) {
      const name = preemptibleDaemon(p[3]);
      daemon = name ? { pid: Number(p[2]), name, percent: 0 } : undefined;
      if (daemon) {
        processes.push(daemon);
      }
    } else if (/^\S/.test(line)) {
      daemon = undefined;
    }
    const m = THREAD.exec(line);
    if (!m) {
      continue;
    }
    threads++;
    const cpu = Number(m[1]);
    if (daemon) {
      preemptible += cpu;
      daemon.percent += cpu;
    } else if (Number(m[2]) <= BACKGROUND_PRIORITY) {
      background += cpu;
    } else {
      foreground += cpu;
    }
  }
  if (!threads) {
    return undefined;
  }
  const cores = (percent) => Math.round(percent) / 100;
  return {
    foregroundCores: cores(foreground),
    backgroundCores: cores(background),
    preemptibleCores: cores(preemptible),
    preemptible: processes
      .filter((d) => d.percent > 0)
      .map((d) => ({ pid: d.pid, name: d.name, cores: cores(d.percent) }))
      .sort((a, b) => b.cores - a.cores),
    threads,
  };
}

/**
 * Foreground, preemptible and background CPU on this machine, in cores
 * (CS-1179, CS-1721). On macOS `ps -M -A` lists every thread's priority
 * and its process's command with no extra privilege (the kernel's own
 * threads aren't listed). Undefined where the platform
 * can't tell: callers fall back to the load average and say so.
 */
export function cpuSplit({ os = platform(), run = tryExecLarge } = {}) {
  if (os !== "darwin") {
    return undefined;
  }
  return parseThreadPriorities(run("ps", ["-M", "-A"]));
}

/**
 * The GPU's busy share, percent, from `ioreg -r -d 1 -c IOAccelerator`:
 * each accelerator's PerformanceStatistics "Device Utilization %", the
 * highest if there are several. Undefined when none is found.
 */
export function parseGpuBusy(text) {
  const values = [
    ...(text ?? "").matchAll(/"Device Utilization %"\s*=\s*(\d+(?:\.\d+)?)/g),
  ].map((m) => Number(m[1]));
  return values.length ? Math.max(...values) : undefined;
}

/**
 * How busy the GPU is now, percent (CS-1179): on macOS, IOAccelerator's
 * "Device Utilization %" (no sudo; one reading, the driver's own short
 * window). Undefined elsewhere, or when the driver doesn't report it.
 */
export function gpuBusy({ os = platform(), run = tryExecLarge } = {}) {
  if (os !== "darwin") {
    return undefined;
  }
  return parseGpuBusy(run("ioreg", ["-r", "-d", "1", "-c", "IOAccelerator"]));
}

/**
 * The machine's state for a study's health bar (CS-404): power source
 * ("ac" or "battery"), battery charge in percent, the load average (1, 5
 * and 15 minutes; not on Windows, where Node reports zeros) and the thermal
 * state ("nominal", or what slowed the machine), the memory pressure
 * (macOS) and how many compute processes an NVIDIA GPU has. A field the platform
 * doesn't tell is left out, so a check of it says "not recorded" instead of
 * passing. Nothing names the machine: macOS's battery line carries an id,
 * which is never kept. On macOS it also keeps foreground and background
 * CPU in cores and the GPU's busy share (cpuSplit, gpuBusy: CS-1179).
 */
export function machineState({
  os = platform(),
  run = tryExecLarge,
  load = loadavg,
} = {}) {
  const out = {};
  if (os !== "win32") {
    out.loadAverage = load().map((v) => Math.round(v * 100) / 100);
  }
  if (os === "darwin") {
    const batt = run("pmset", ["-g", "batt"]) ?? "";
    const source = /Now drawing from '([^']+)'/.exec(batt)?.[1];
    if (source) {
      out.power = /battery/i.test(source) ? "battery" : "ac";
    }
    const charge = /\t(\d{1,3})%;/.exec(batt)?.[1];
    if (charge !== undefined) {
      out.battery = Number(charge);
    }
    const therm = run("pmset", ["-g", "therm"]);
    if (therm !== undefined) {
      const limit = Number(/CPU_Speed_Limit\s*=\s*(\d+)/.exec(therm)?.[1]);
      const level = Number(
        /thermal warning level set to (\d+)/i.exec(therm)?.[1],
      );
      out.thermal =
        Number.isFinite(limit) && limit < 100
          ? `CPU speed limited to ${limit}%`
          : Number.isFinite(level) && level > 0
            ? `thermal warning level ${level}`
            : "nominal";
    }
    // The kernel's memory pressure level: 1 normal, 2 warning, 4 critical.
    const pressure = run("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"]);
    const named = { 1: "normal", 2: "warning", 4: "critical" }[Number(pressure)];
    if (named) {
      out.memoryPressure = named;
    }
    const cpu = cpuSplit({ os, run });
    if (cpu) {
      out.cpu = {
        foregroundCores: cpu.foregroundCores,
        backgroundCores: cpu.backgroundCores,
        preemptibleCores: cpu.preemptibleCores,
      };
    }
    const gpu = gpuBusy({ os, run });
    if (gpu !== undefined) {
      out.gpuBusyPercent = gpu;
    }
  } else if (os === "win32") {
    const battery = run("powershell", [
      "-NoProfile",
      "-Command",
      "(Get-CimInstance Win32_Battery | Select-Object -First 1).BatteryStatus",
    ]);
    // Win32_Battery.BatteryStatus 2: on AC power; no battery: a desktop.
    out.power = !battery || battery === "2" ? "ac" : "battery";
  } else if (os === "linux") {
    const online = run("sh", [
      "-c",
      "cat /sys/class/power_supply/A*/online 2>/dev/null",
    ]);
    if (online === "1" || online === "0") {
      out.power = online === "1" ? "ac" : "battery";
    }
  }
  // Other processes computing on an NVIDIA GPU, by count (never a name or an
  // id). Only compute processes: nvidia-smi doesn't list every graphics user,
  // and elsewhere the OS says nothing, so the field is left out.
  const apps = run("nvidia-smi", [
    "--query-compute-apps=pid",
    "--format=csv,noheader",
  ]);
  if (apps !== undefined) {
    out.gpuComputeProcesses = apps.split("\n").filter((l) => l.trim()).length;
  }
  return out;
}

/** Static conditions: power source, power plan, GPU driver and clocks. */
export function conditions({
  run = tryExec,
  os = platform(),
  names = ownNames(),
} = {}) {
  const out = {};
  const gpu = run("nvidia-smi", [
    "--query-gpu=driver_version,clocks.max.graphics,clocks.max.memory,power.limit",
    "--format=csv,noheader,nounits",
  ]);
  if (gpu) {
    const [driver, maxGraphics, maxMemory, powerLimit] = gpu
      .split("\n")[0]
      .split(",")
      .map((s) => s.trim());
    Object.assign(out, {
      gpuDriver: driver,
      gpuMaxClockMHz: Number(maxGraphics),
      gpuMaxMemoryClockMHz: Number(maxMemory),
      ...(Number.isFinite(Number(powerLimit))
        ? { gpuPowerLimitW: Number(powerLimit) }
        : {}),
    });
    // The GPU's own thermal limits: its target temperature and how far
    // below the throttle limit slowdown starts (T.Limit offsets, °C).
    const q = run("nvidia-smi", ["-q", "-d", "TEMPERATURE"]) ?? "";
    const field = (name) => {
      const v = Number(q.match(new RegExp(`${name}\\s*:\\s*(-?\\d+)`))?.[1]);
      return Number.isFinite(v) ? v : undefined;
    };
    const target = field("GPU Target Temperature");
    const slowdown = field("GPU Slowdown T.Limit Temp");
    if (target !== undefined) {
      out.gpuTargetTemperatureC = target;
    }
    if (slowdown !== undefined) {
      out.gpuSlowdownTLimitC = slowdown;
    }
  }
  if (os === "win32") {
    const plan = run("powercfg", ["/getactivescheme"]);
    // A plan is often named after its owner: scrubbed here, where it is
    // read, so every writer of a run gets the clean value (CS-733).
    const planName = plan?.match(/\(([^)]+)\)/)?.[1];
    out.powerPlan = planName === undefined ? undefined : scrub(planName, names);
    const battery = run("powershell", [
      "-NoProfile",
      "-Command",
      "(Get-CimInstance Win32_Battery | Select-Object -First 1).BatteryStatus",
    ]);
    // Win32_Battery.BatteryStatus 2: on AC power; no battery: a desktop.
    out.power = !battery
      ? "AC (no battery)"
      : battery === "2"
        ? "AC"
        : "battery";
  }
  out.machineState = machineState({ os, run });
  return out;
}

/**
 * Starts sampling (GPU every 250 ms, CPU every second) until `stop()`.
 * `window(start, end)` summarizes the samples between two Date.now() times.
 */
export function startSampler() {
  const gpu = [];
  const cpu = [];
  const children = [];
  // Thermal headroom (T.Limit: °C below the throttle limit) where the
  // driver reports it; an unknown field would fail the whole query.
  const headroom = /^\s*-?\d+/.test(
    tryExec("nvidia-smi", [
      "--query-gpu=temperature.gpu.tlimit",
      "--format=csv,noheader,nounits",
    ]) ?? "",
  );
  const gpuChild = spawn(
    "nvidia-smi",
    [
      `--query-gpu=clocks.gr,clocks.mem,temperature.gpu,power.draw,utilization.gpu,clocks_event_reasons.active,pstate${headroom ? ",temperature.gpu.tlimit" : ""}`,
      "--format=csv,noheader,nounits",
      "-lms",
      "250",
    ],
    { windowsHide: true },
  );
  gpuChild.on("error", () => {}); // no NVIDIA GPU: GPU telemetry unavailable
  let gpuBuffer = "";
  gpuChild.stdout?.on("data", (chunk) => {
    gpuBuffer += chunk;
    const lines = gpuBuffer.split("\n");
    gpuBuffer = lines.pop();
    for (const line of lines) {
      const [
        clock,
        memory,
        temperature,
        power,
        utilization,
        reasons,
        pstate,
        tlimit,
      ] = line.split(",").map((s) => s.trim());
      if (!clock || Number.isNaN(Number(clock))) {
        continue;
      }
      gpu.push({
        t: Date.now(),
        clock: Number(clock),
        memory: Number(memory),
        temperature: Number(temperature),
        power: Number(power),
        utilization: Number(utilization),
        reasons: parseInt(reasons, 16) || 0,
        pstate,
        ...(tlimit !== undefined && Number.isFinite(Number(tlimit))
          ? { headroom: Number(tlimit) }
          : {}),
      });
    }
  });
  children.push(gpuChild);
  if (platform() === "win32") {
    // Effective CPU speed, and how busy the whole machine is (background
    // work such as indexing or scans shows up here).
    const cpuChild = spawn(
      "typeperf",
      [
        "\\Processor Information(_Total)\\% Processor Performance",
        "\\Processor Information(_Total)\\% Processor Utility",
        "-si",
        "1",
      ],
      { windowsHide: true },
    );
    cpuChild.on("error", () => {});
    let cpuBuffer = "";
    cpuChild.stdout?.on("data", (chunk) => {
      cpuBuffer += chunk;
      const lines = cpuBuffer.split("\n");
      cpuBuffer = lines.pop();
      for (const line of lines) {
        // "time","performance","utility": the header row names the
        // machine; it isn't numeric and is skipped.
        const [, performance, utility] = line
          .split(",")
          .map((v) => Number(v.replace(/"/g, "")));
        if (Number.isFinite(performance)) {
          cpu.push({ t: Date.now(), performance, utility });
        }
      }
    });
    children.push(cpuChild);
  }

  const mean = (list) =>
    list.length ? list.reduce((a, b) => a + b, 0) / list.length : undefined;
  return {
    available: () => ({ gpu: gpu.length > 0, cpu: cpu.length > 0 }),
    /** All samples so far (for the run's timeline). */
    samples: () => ({ gpu, cpu }),
    /** The latest GPU temperature, °C. */
    gpuTemperature: () => gpu.at(-1)?.temperature,
    /** Mean CPU utility over the last `seconds`, % (undefined: no data). */
    cpuUtility(seconds = 3) {
      const recent = cpu.filter((s) => s.t >= Date.now() - seconds * 1000);
      return mean(recent.map((s) => s.utility).filter(Number.isFinite));
    },
    window(start, end) {
      const g = gpu.filter((s) => s.t >= start && s.t <= end);
      const c = cpu.filter((s) => s.t >= start && s.t <= end);
      let reasons = 0;
      let slowed = 0;
      let thermal = 0;
      for (const s of g) {
        reasons |= s.reasons;
        if (Object.keys(SLOWDOWN).some((bit) => s.reasons & Number(bit))) {
          slowed++;
        }
        // Thermal slowdowns (software, hardware) and hardware slowdown:
        // conditions, unlike clocks, which follow the workload.
        if (s.reasons & (0x20 | 0x40 | 0x8)) {
          thermal++;
        }
      }
      return {
        gpuSamples: g.length,
        gpuClockMeanMHz: mean(g.map((s) => s.clock)),
        gpuClockMinMHz: g.length
          ? Math.min(...g.map((s) => s.clock))
          : undefined,
        gpuMemoryClockMeanMHz: mean(g.map((s) => s.memory)),
        gpuTemperatureMaxC: g.length
          ? Math.max(...g.map((s) => s.temperature))
          : undefined,
        gpuTemperatureStartC: g[0]?.temperature,
        /** Least thermal headroom (°C below the throttle limit). */
        gpuHeadroomMinC: g.some((s) => s.headroom !== undefined)
          ? Math.min(
              ...g
                .filter((s) => s.headroom !== undefined)
                .map((s) => s.headroom),
            )
          : undefined,
        gpuPowerMeanW: mean(g.map((s) => s.power)),
        gpuUtilizationMean: mean(g.map((s) => s.utilization)),
        /** Fraction of samples with a power or thermal slowdown reason. */
        gpuSlowedFraction: g.length ? slowed / g.length : undefined,
        gpuThermalFraction: g.length ? thermal / g.length : undefined,
        gpuSlowdownReasons: Object.entries(SLOWDOWN)
          .filter(([bit]) => reasons & Number(bit))
          .map(([, name]) => name),
        cpuSamples: c.length,
        cpuPerformanceMean: mean(c.map((s) => s.performance)),
        cpuPerformanceMin: c.length
          ? Math.min(...c.map((s) => s.performance))
          : undefined,
        cpuUtilityMean: mean(c.map((s) => s.utility).filter(Number.isFinite)),
      };
    },
    stop() {
      for (const child of children) {
        child.kill();
      }
    },
  };
}

/**
 * Waits until the GPU is within `marginC` of its idle temperature (or
 * `maxMs` passes), so each run starts from the same thermal state.
 * Returns the time waited, ms.
 */
export async function cooldown(sampler, idleC, marginC = 3, maxMs = 60000) {
  const start = Date.now();
  if (idleC === undefined) {
    return 0;
  }
  while (Date.now() - start < maxMs) {
    const t = sampler.gpuTemperature();
    if (t !== undefined && t <= idleC + marginC) {
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return Date.now() - start;
}

/**
 * Waits until the machine is quiet (CPU utility under `maxPercent` over
 * the last 3 s) or `maxMs` passes: background work (indexing, scans,
 * updates) starts when a machine sits without input. The CLI sets the
 * limit from the idle level it measured (a development machine is never
 * fully idle). Returns the wait and the utility when the run started.
 */
export async function quiet(sampler, maxPercent = 15, maxMs = 30000) {
  const start = Date.now();
  let utility = sampler.cpuUtility();
  while (Date.now() - start < maxMs) {
    utility = sampler.cpuUtility();
    if (utility === undefined || utility < maxPercent) {
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { quietMs: Date.now() - start, backgroundCpuUtility: utility };
}

/**
 * Keeps the machine and display awake while the suite runs (Windows:
 * SetThreadExecutionState from a helper process, as video players do; no
 * power settings change). Released when `release()` is called or the
 * runner exits.
 */
export function keepAwake() {
  if (platform() !== "win32") {
    return { held: false, release() {} };
  }
  const script = [
    "Add-Type -Name P -Namespace W -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'",
    // ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED (0x80000003,
    // as an unsigned decimal: PowerShell reads the hex as a negative int).
    "[void][W.P]::SetThreadExecutionState([uint32]2147483651)",
    "while ($true) { Start-Sleep -Seconds 30 }",
  ].join("; ");
  const child = spawn("powershell", ["-NoProfile", "-Command", script], {
    windowsHide: true,
    stdio: "ignore",
  });
  child.on("error", () => {});
  const release = () => child.kill();
  process.once("exit", release);
  return { held: true, release };
}
