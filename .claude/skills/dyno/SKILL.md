---
name: dyno
description: Use before measuring, checking images, running the Lab's parity suites, starting a Dyno server, reading or exporting the Docs page, or starting heavy work (tests, builds) in Cesium 2.0. Covers the dyno command (status, data status, measure, result, suite, lab, serve, docs export), which suite a change needs, which instrument answers which question, how to read a verdict, and what never goes in a public pull request.
---

# dyno

`dyno` is Dyno's command line: the benchmark suite, the Lab's harnesses, Dyno's servers, the Docs page's export, setup's data, and measurements a program starts and watches. `dyno --help` lists the commands and `dyno <command> --help` says what each takes. Run it as `npx @cesium/dyno <command>`, from the repository root or from any folder below it (the bin is the private workspace package `tools/dyno`, named `@cesium/dyno`, which runs `bench/dyno.mjs`; the root declares it, and `pnpm install` links it). `node bench/dyno.mjs <command>` and `npm run dyno:cli -- <command>` at the repository root do the same. Always keep the scope: `dyno` is also the name of an unrelated public npm package, and `npx` given the bare name downloads and runs it wherever the workspace link is missing (a fresh clone, an older worktree, a checkout where `pnpm install` hasn't run), with no prompt when there is no terminal (agents, CI). Only Cesium can publish under `@cesium`, so `npx @cesium/dyno` can't reach an outside package: with the link missing it fails, and `pnpm install` at the root fixes that. The old `node bench/suite/cli.mjs` and `node bench/run.mjs` still work and say the new command.

For a program: every command takes `--json` and prints one object with `api_version`, `command` and `ok`. Exit codes: 0 ok, 1 a problem found or the run failed, 2 usage, 3 not built yet (the item is named), 4 refused (out-of-date data, a busy machine, a held port). Nothing prompts; anything unclear fails with exit 2.

## Before heavy work

The machine is shared. A measurement taken while tests or builds run measures them.

- Run `dyno status --json` before a full test suite, a build or a measurement. `state` is `busy` (a measurement runs), `waiting-for-quiet` (one is queued behind other work) or `quiet`. While it is `busy` or `waiting-for-quiet`, start no heavy work and let what runs finish.
- `dyno status --exit-code` exits 4 while a measurement runs or waits and 0 when none does, so a gate can read the exit code alone.
- The affected-tests gate (`node scripts/affectedTests.mjs`, `AGENTS.md`'s "Testing cadence") asks for you: a run of more than 50 related and input tests, the full suite, or a `test:data` run waits while Dyno says `busy` or `waiting-for-quiet`.
- What lets a queued measurement start is `machine.quiet_enough` (CS-1179). On macOS it reads two CPU figures from thread priorities (`ps -M -A`, no extra privilege): foreground CPU (threads above priority 4) and background CPU (priority 4 and below: indexing, media analysis, other background quality-of-service work). It also reads the GPU's busy share (IOAccelerator's "Device Utilization %", no sudo). Foreground CPU per core must be below `DYNO_QUIET_FOREGROUND` (0.2), background CPU per core below `DYNO_QUIET_BACKGROUND` (0.2) and the GPU below `DYNO_QUIET_GPU` (15 percent). Background CPU has a separate bar that counts only threads at priority 4 and below. The bar is provisional: one noise test, each arm run once and under different foreground and GPU conditions, suggests that about 0.29 to 0.42 per core of background CPU made time to settle longer and noisier on both engines, while about 0.12 per core in one run left results alone. A repeated, interleaved test at several levels would settle it (`bench/suite/DESIGN.md`, "The quiet rule"). Where the CPU can't be split by priority, the load average per core decides (`DYNO_QUIET_LOAD`, 0.3), and `machine.cpu.note` says so. A measurement's record keeps the figures it started beside (`machine_at_start`). It also keeps the bars it waited for, with where each came from (`quiet_bars`, and `quietBars` in the run's result). With any bar above its default, a run's verdict says "measured on a busy machine" with the loosened bars; read such a result as noisier than a quiet one. Under loosened bars, the cold start's own first-frame budget is a recorded warning instead of a stop (exit 0); under the default bars it still stops the run (exit 1).
- `dyno data status` says which of setup's datasets are out of date and the command that fixes each (`npm run setup`, `npm run sky -- build`). Measuring is refused while any is out of date.

## Which suite a change needs

- **Tests**: the affected-tests gate (`node scripts/affectedTests.mjs`) before each commit; a merge train runs the full suite, `test:data` for frames, time or crs or a `test/data` change, and the Lab suites its rendering changes call for; the full suite with the data tests runs nightly. The gate prints the Lab suites and image checks below that the change's rendering files call for, and runs none of them: they need the `gpu` lock.
- **The test suite's wall time**: `dyno measure start tests --commits <base>,<tip> --targets unit,unit-isolated,integration --reps 5 --build` (`--targets full` for `npm test`'s whole suite). It times Vitest in each commit's own snapshot worktree, built first (`--build`, not timed), and records `suiteMs` per project. A repetition with a failed test is flagged and gets no wall time.
- **Rendering** (shaders, passes, materials, lighting, tiles): the Lab's parity suites, `dyno lab parity` and the ones for what you touched (`models`, `globe`, `imagery`, `translucency`, `customShader`, `tracks`, `heights`, `tileset`, `lod`, `selection`), and the image checks, `dyno suite images`. Compare against the previous commit as well as a base commit. Explain any pixel difference before accepting it: Metal's compiler can reorder a float sum when a kernel changes.
- **Performance**: `dyno measure start suite --changed --tier quick` while developing (the scenes of the areas your files fall in), `--tier standard` before a commit that changes performance. Say what the run is meant to move: `--primary cpuP50 --guardrails settleMs,bytes --hypothesis "…"`.
- **Startup**: `dyno suite coldstart --port <your leased port>` (a page's first frame against its budget). Its dev server listens on 4101 unless `--port` says otherwise, and dyno doesn't pick a free port for it the way `serve` does: 4101 can be another executor's leased port, so a scripted run always passes `--port`.
- **Allocation per tick**: `dyno lab alloc`.
- **A shader's or a pass's cost**: `dyno lab shaderCost`, `translucencyCost`, `observerCost`.
- **The sky and the atmosphere**: `dyno lab sky`, `atmosphere`, `ibl`, `observer`.
- **History**: `dyno suite alerts` (change points across runs, with their triage) and `dyno suite compare <old.json> [new.json]`.

`dyno lab --commit <rev>` serves a commit from a snapshot worktree under `.bench/`, so you can keep working while it runs, and the comparison against it is real: the snapshot runs the commit's own workspace packages (`@cesium/*`, linked in `.bench/<sha>/node_modules`), never your worktree's. Before CS-919 it ran the worktree's, so a `--commit` comparison made before that fix showed no difference whatever changed. Since the move to pnpm (CS-1091), the snapshot installs its own tree: `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline` inside the snapshot, once per lockfile, from the shared store in a few seconds, with the pinned 1.x (`cesium-1x`) among its packages; no 1.x build step and no `CESIUM_BUILD_DIR`. A commit from before the move, with `package-lock.json`, installs its own with `npm ci --ignore-scripts`. pnpm links each workspace package's siblings into that package's own `node_modules`, so the worktree's folders can't be shared. A failed install stops the run. Nothing a snapshot run does writes outside `.bench/` and the results store. Pass your leased port: `--port <n>`.

## Measuring

- Measure only through dyno: `dyno measure start <suite|images|coldstart|lab> [its options] --caller <you>` queues a measurement until the machine is quiet and returns a handle at once. Follow it with `dyno measure status <handle>`, or read its completion record, a line in `~/.cesium-bench/dyno/events.jsonl`. Nothing runs when it ends. `dyno suite run` runs one at once, in the foreground, under the same run lock.
- **The ion token.** Every headless run (`dyno suite run`, `suite images`, `suite coldstart`, `lab`, and `dyno measure start` for each, the nightly's too) reads it at run time, in this order: `VITE_ION_TOKEN` as the dev server sees it (the environment, then `.env.development.local`, `.env.development`, `.env.local`, `.env` at the repository root, as Vite reads them); in a linked worktree whose env files don't set it, the main checkout's env files next, for the token alone. Not when the environment sets `VITE_ION_TOKEN`, even empty, and not in Dyno's own trees under any `.bench` folder. A dev server never does this: it reads its own tree's env files only, so an executor copies `.env.local` into its worktree (`cp -p`). Then the token pasted in Dyno's ion token settings with Remember on, which Dyno's dev server saves on this machine (`~/.cesium-bench/dyno/secrets/ion-token`, or under `DYNO_STATE`, mode 600, outside the repository; a session-only paste never goes to disk, and clearing deletes it); then, only when the run needs the person's own token, the login Keychain's generic password with the service name `cesium-dyno-ion-token` (macOS, read only; `DYNO_TOKEN_KEYCHAIN=off` skips it). It seeds the token into each page's sessionStorage, only on pages from this machine (`lab --url` and `suite coldstart --url` elsewhere need `--allow-remote-token`), and holds it in memory only; it never goes into a build, a URL, a result, a log or anything off the machine. No page reads the saved token back. Without a token, `suite run` and `suite images` refuse the scenes that need one and `lab` the harnesses that do, by name. Dyno's pages in a browser use a token pasted in that browser first, then `VITE_ION_TOKEN`; the settings say which one headless runs use. Never set `DEBUG=pw:protocol` on a run with a token: it prints the init script. Nor `DEBUG=vite:env` or `DEBUG=vite:config` on a dev server: they print the resolved env and config, the token with them. To add the Keychain item, the owner runs `security add-generic-password -s cesium-dyno-ion-token -a "$USER" -w` in Terminal and types the token at the prompt, never on the command line. Never print the env files, the saved token's file or the Keychain item.
- **The Google Maps key and the iTwin share key** (`VITE_GOOGLE_MAPS_KEY`, `VITE_ITWIN_SHARE_KEY`) go the same way as the ion token, with fewer sources: from the environment or the env files only, seeded into the page's sessionStorage at run time, and never in a build, a result, a log, or any URL but the provider's own request. A page also takes a key pasted in that session (sessionStorage only, never localStorage). There is no saved key and no Keychain item for them.
- One measurement at a time per machine: the run lock queues a second one and says whose it waited for.
- No ad-hoc timing. Cite run ids (`dyno result list`) under `bench_runs` in your report.
- `--fake` gives a simulated target with deterministic results, for tests of code that calls dyno. It never touches the GPU.

## Reading a verdict

`dyno result show <run-id>` gives the run's identity, validity and verdict:

- `verdict` is `pass`, `marginal` or `fail`. The primary metric `improved`, `regressed` or made `no clear change` (a geometric mean of candidate-to-baseline ratios across scenes, with how many scenes got better and worse). A guardrail is `broken` in the scenes listed.
- `validity` counts runs that were valid, had warnings (the machine was busy, the GPU throttled or didn't cool) or were invalid. A verdict from runs with warnings is a reason to measure again on a quiet machine, not a result.
- Agreement between two runs is precision, not accuracy: two runs that agree can share the same error.

## What never goes in a public pull request

Measured values (milliseconds, bytes, frame times), machine configurations and traces stay in the results store: they carry machine details. `dyno result show` leaves values out unless you pass `--values`; never paste what `--values` prints. Write the verdict in words ("no clear change in CPU frame time across the four core scenes") and give the run id to the owner.

## Servers

- `dyno serve start dyno` starts your own server, detached, on a free port from 5200 to 5299, one per worktree: run it again and it says where the running one is. `dyno serve status`, `logs` and `stop` follow it. `--port <n>` takes your leased port; a port anything else listens on is refused.
- 5190 (Dyno) is the owner's. `--owner` starts or stops it, only from the main checkout, and only when the owner asks. To look at it, open a browser tab of your own. The handbook is Dyno's Docs page (`#/docs`): there is no server of its own. The owner's old one on 5199 stays until the owner agrees to stop it (`dyno serve stop handbook --owner`, then).
- `dyno docs export` builds the Docs page as one self-contained HTML page for outside readers (the Docs page's "Export one page" does the same) and runs `hitld publish check` on it. It is a heavy build: check `dyno status` first, and run it at `nice -n 5`. `--skip-check` is for CI only, never for a page that is handed out.

## Machine-wide locks

Two hitld locks remain, shared by every project on this machine, so two projects' GPU runs and measurements don't pile up and fail each other's timing. The names are the same in every project's `policy.json`: `gpu` and `benchmark`, and `merge-queue`, which is per repository and the main session's.

- `gpu`: `dyno lab`, and any browser run that creates a WebGPU or WebGL device.
- `benchmark`: a measurement. Dyno takes it, and queues each one until the machine is quiet.
- No lock: tests of any size (focused runs, the affected-tests gate, the full suite, `test:data`), type checks, lint, builds, installs (`checkBundle` among them) and a new executor worktree's offline install from the local store (`pnpm install --frozen-lockfile --ignore-scripts --prefer-offline`) (owner, 2026-11-24 and 2026-11-29, CS-1504). Run them at `nice -n 5` with Vitest's workers capped, and start none while `dyno status` says `busy` or `waiting-for-quiet`. Where an orchestrator gives you a gate script, `gate && step` in one command does the waiting.
- Lock each GPU step, not a chain. Pass `--pid` so a dead job's lock goes stale, and a TTL longer than the step. Never break a lock; `npx hitld env status` shows its holder.

Run the lock, the step and the unlock in one command, for example:

```sh
npx hitld env lock --resource gpu --dispatch "$ID" --wait --pid $$ --ttl-seconds 5400 >/dev/null &&
  { trap 'npx hitld env unlock --resource gpu --dispatch "$ID" >/dev/null' EXIT; npx @cesium/dyno lab parity; }
```

Where an orchestrator gives you a lock script, `script gpu … <command>` in one command does the same.
