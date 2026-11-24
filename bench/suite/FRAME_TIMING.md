# Frame timing: what the suite measures per frame, for both engines

This note says how the suite measures a frame's cost, so that 1.x and 2.0
compare like with like (CS-1152). The code is `suite.ts` (the motion
loop and the two adapters), `frameTiming.ts` (the timers, the waits and
the motion's GPU sampling), `deviceLost.mjs` (what the runner does when
a device is lost) and `gpuTimer.mjs` (method versions).

## The three numbers per frame

Every orbit records three numbers per tick while the camera moves. The
first two are taken the same way for both engines. The third is timed on
the GPU, by each engine's own timer.

- **CPU per frame** (`cpuP50`, `cpuP95`): main-thread time inside the
  engine's frame call, `performance.now()` before and after. 1.x:
  `viewer.render()`. 2.0: `engine.renderFrame()`.
- **Frame interval** (`frameP50`, `frameP95`, `frameP99`, `over33`,
  `over100`): the time between two `requestAnimationFrame` callbacks.
  What it measures depends on the scenario (below).
- **GPU per frame** (`gpuP50`): timer queries on the GPU's own clock,
  the median of the frames measured in the motion (`gpuSamples` says how
  many). Results arrive a few frames late, and a frame isn't measured
  while every query is still in flight. After each frame the suite takes
  the latest result if it's new: when several arrive between two frames,
  only the latest is kept. The median is subsampled, never counted twice
  (`MotionGpuSamples`).
  - 1.x: a `TIME_ELAPSED` query (`EXT_disjoint_timer_query_webgl2`)
    around `viewer.render()`, from the frame's first GL command to its
    last, gaps between them included. As the extension's example does,
    the suite reads a result's availability first, then the disjoint
    flag; once the flag is set, every result pending then is dropped. A
    zero result means the query timed no GPU work, not a free frame, so
    it isn't a sample (`zeros` counts them), as 2.0's timer counts a pass
    whose queries weren't written for nothing. Timer version 101.
  - 2.0: WebGPU timestamp queries around each pass (`GpuTimer`), the time
    any pass ran, overlap counted once and gaps not at all. Work outside
    the passes (copies, clears, presenting) isn't in it. Timer version 3:
    the engine's timer 2, each measured frame's own result.

The two GPU timers use the same clock but don't cover the same work:
1.x's counts the gaps between commands, and 2.0's doesn't. So Dyno never
takes a ratio between them (`comparableGpu`): not in a headline, a
report's tiles or scene tables, the scorecard or a budget. The Overview
shows both engines' values side by side, labeled, and its GPU tile says
why it has no ratio. The GPU-paced orbit's frame interval is the
comparison between engines, measured one way, with no extension.

### The WebGL timer query in the runner's browser

The runner's browser is Chromium-based (Edge by default,
`BENCH_CHANNEL`). On macOS, through ANGLE's Metal back end, it exposes
`EXT_disjoint_timer_query_webgl2` with no flag, and a `TIME_ELAPSED`
query returns a result (probed for CS-1152, with and without
`--enable-webgl-draft-extensions`, `--enable-privileged-webgl-extensions`
and `--enable-webgl-developer-extensions`: none changed it). Where a
browser doesn't expose the extension, 1.x records no GPU time, as before.
The suite's environment record says whether it's there
(`webgl2.timerQuery`).

## The orbits, and what the frame interval is in each

| Scenario         | Browser                  | Frame interval is                                |
| ---------------- | ------------------------ | ------------------------------------------------ |
| `cold-orbit`     | vsync on                 | whole display refreshes                          |
| `uncapped-orbit` | vsync and rate limit off | how often the page submits a frame, not its cost |
| `paced-orbit`    | vsync and rate limit off | a frame's whole cost, CPU and GPU                |
| `warm-orbit`     | vsync on                 | whole display refreshes, content already loaded  |

- **With vsync**, a frame that misses a refresh waits for the next one,
  so the interval comes in whole refreshes. It says whether the engine
  keeps up with the display, not what a frame costs.
- **Uncapped** (`--disable-gpu-vsync`, `--disable-frame-rate-limit`),
  `requestAnimationFrame` doesn't wait for the GPU. An engine whose
  frame call returns before its GPU work is done can submit frames much
  faster than the GPU runs them: the queue grows until the browser stops
  the page, then drains. The interval is then short most of the time,
  with long stalls. Its mean follows the GPU; its median follows the CPU.
  1.x's interval tracks its CPU time, because its frame call already
  costs more than its GPU work.
- **GPU-paced** (`"pace": "gpu"`, in the uncapped browser): after each
  frame call, the tick waits until the GPU has finished everything
  submitted, and only then asks for the next animation frame. The
  interval is the frame's whole cost: CPU, the GPU work that didn't
  overlap it, and the browser's own work between frames. `gpuWaitP50` is
  the wait alone, from the frame call's return to the GPU done.
  - 2.0 waits on `device.queue.onSubmittedWorkDone()`.
  - 1.x waits on a fence: `fenceSync`, `flush`, then
    `getSyncParameter(SYNC_STATUS)`. It doesn't use `clientWaitSync`,
    since WebGL caps its timeout (`MAX_CLIENT_WAIT_TIMEOUT_WEBGL`, often
    0\) and it would block the page.
  - Both are polled the same way, once a task (`pollUntil`): a WebGL
    sync object's status only changes between tasks, and WebGPU's
    promise resolves in one.

### The GPU-paced orbit's floor: an assumption, not a measurement

The paced interval also holds what each browser path costs to tell the
page that the GPU is done: a fence's status through ANGLE for 1.x, a
promise through Dawn for 2.0, each seen at the next task. The comparison
assumes those two costs are alike and small next to a frame. CS-1152
didn't measure them on an empty scene; until someone does, read a small
difference between the engines' paced intervals as within that
assumption, not as a result.

### Before the motion, and when the device is lost

Before every orbit's motion, the suite waits for queued work to drain
(at most 60 s; past it the run fails with "queued GPU work didn't
drain"), and counts only GPU results that arrive after. An uncapped
settle can leave seconds of queued frames, which would otherwise run
into the motion. A result also carries the engine tick it was measured
in, and one from before the motion's first tick is dropped; but the
suite renders outside the engine's loop, which doesn't advance the tick,
so there the drain is what keeps a settle frame out. The GPU-paced orbit
paces its settle and its settle after the motion too, so it never has
more than one frame in flight.

A lost WebGPU device fails the run with `reason: "device-lost"`, instead
of measuring nothing: a lost device's `onSubmittedWorkDone` resolves at
once, which would read as a GPU that takes no time. The runner then
stops that scene and scenario (its remaining repetitions and
configurations are recorded as not run, with why), closes the browser
the run used, and runs the next scene and scenario in a fresh browser.
The run's results list each loss under `deviceLost`. It goes on rather
than stopping, because the loss belongs to one workload and the other
scenes measure apart from it; it never repeats the workload that lost
the device.

### The uncapped orbit can lose the device

On milk-truck-fleet, 2.0's uncapped orbit queues minutes of GPU work
(see below). In the nightly of 2026-11-23 it raised "Instance dropped"
errors, and in CS-1152's proof run the next runs in the same browser
found no WebGPU adapter at all. The GPU is shared with every other app,
so whether that scene stays in the uncapped orbit is the owner's call
(CS-1173).

## When the method changed, the series start again

`gpuTimer.mjs` versions each change, so numbers measured two ways are
never one series: trends, change-point alerts, the scorecard and budgets
compare a run only with runs measured the same way, and
`annotations.json` marks where each series starts.

- **GPU timer 3** (2.0): before it, timer 2's value was read smoothed
  every tick. Timer 2's `gpuP50` is kept apart as `gpuSmoothedP50`.
- **`motionStart` 2**: every orbit's motion starts with the GPU idle.
  An uncapped run without it began behind whatever the settle had
  queued, which moved its frame intervals: they're kept apart
  (`frameP95QueuedStart` and the like).

## Frame interval p95, labeled for what it is

The interval is defined the same way for both engines in every orbit,
but it means different things in different orbits. So Dyno names it
"frame interval", and the Overview's per-frame table says what it means
in the orbit shown. The headline tile is a geometric mean over every
orbit the run measured: read it with the table. Only the GPU-paced
orbit's interval is a frame's cost for both engines, and the report's
"along the camera path" diagnosis plots it there; elsewhere, it plots
CPU per frame.

## Two odd 2.0 results, explained (the nightly of 2026-11-23)

Both come from the uncapped orbit, where `requestAnimationFrame` doesn't
wait for the GPU. Neither is a bug in the GPU timer itself.

- **milk-truck-fleet's GPU per frame, uncapped.** The fleet's 100,000
  instanced trucks cost the GPU a great deal per frame: in the vsync
  orbit, its frame interval and its GPU time agree. Uncapped, the page
  submitted frames many times faster than the GPU could run them, so the
  queue backed up long past the motion's end. Few timer results came
  back during the motion, and the suite read the timer's smoothed value
  every tick, so `gpuP50` mostly repeated a value smoothed during the
  settle, below the frame's real GPU cost. That was a Dyno bug in how it
  sampled, now fixed (timer 3): each result counts once, and the motion
  starts with the GPU idle. The cost itself is real, the engine's: it is
  for the main session to file, not for Dyno.
- **aec-design-site's frame interval p95, uncapped, against a p50 far
  below its GPU time per frame.** 2.0's frame call returns well before
  its GPU work is done, so it submits frames far faster than the GPU
  runs them. The queue grows until the browser holds the page back, for
  a stall of many frames' GPU time. The p50 is the submit rate, the p95
  is a stall, and the mean interval over the motion matches 2.0's GPU
  time per frame. That is a queue backing up, not a real cost per frame
  and not a timer bug. The GPU-paced orbit measures what the frame
  costs.
