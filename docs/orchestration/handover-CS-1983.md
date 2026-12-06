# Hand-over: run 2026-11-19-1 moves to the Windows laptop (CS-1983)

Written 2026-12-05 by the executor for CS-1983, from the orchestrator's state at the wind-down, and brought up to date at the move. It is for the successor orchestrator and the chief of staff on the Windows laptop. They start from a fresh clone and a fresh session, with none of the Mac's orchestrator folder.

As of main `8f6bd9b370`.

Why: the work moves to a second machine. The owner asked to let in-progress work finish, start nothing new, put everything a fresh clone and a fresh session need in the repository, and make a bundle. Then, through the question tool: "Enroll and run there".

Read this with `AGENTS.md` (the executor contract and the project rules), the `work-items` and `dyno` skills, and the items named below. Where this note and `AGENTS.md` differ, `AGENTS.md` wins.

**Not decided here:** what the owner answers on any open decision; whether the Mac's helper scripts get ported (this note says what replaces each, not who ports it); hitld's own Windows support (hitld's issues own it); Dyno's quiet bar on Windows (CS-1917 owns loosening it); image baselines on the laptop (the owner starts them, section 5).

## 1. Resuming the run on the Windows laptop

### What travels

- **The repository**, as a git bundle made on the Mac at a clean point. It carries main (`cesium-2.0-webgpu-poc`), every `hitld/CS-*` branch, and the `refs/hitld/*` refs (claims, archives). Fetch it into the laptop's clone with every ref:

  ```sh
  git fetch <bundle file> 'refs/heads/*:refs/heads/*' 'refs/hitld/*:refs/hitld/*'
  npx hitld work check --branches
  ```

  `work check --branches` catches an ID taken on both sides. The branch that arrives second gives its item a new number.

- **The transfer folder**, beside the bundle and never in the repository. It is private to the owner. It holds macOS reference copies of the helper scripts (section 6), the start-hold file, the green files and park notes for the parked branches (section 3 summarizes them), and the private decision addenda: the owner's answers in force for briefs, which every brief applies. They cover CS-1744, CS-1798, CS-1837, CS-1892, CS-1895, CS-1904, CS-1905, CS-1909, CS-1924, CS-1925, CS-1926, CS-1934, CS-1935, CS-1936, CS-1937, CS-1938, CS-1939, CS-1940, CS-1941, CS-1942, CS-1943, CS-1944, CS-1969, CS-1970, CS-1971, CS-1981, CS-1984, CS-1985 and CS-1988, plus the quiet-bar and MPL rulings. Read them before writing any brief.
- **The private store** (the run state, the ledger, decisions, the private term list) travels through hitld's store remote, never through the repository.

### Store enrollment for the laptop

The laptop becomes a store device before it holds the lease. hitld rc.1 has no Windows keychain, so the laptop uses the `--cloud` path, which prints the device's private key once.

1. On the laptop, run `npx hitld store device init --cloud`. It prints the private key once. Put it in the laptop's environment as `HITLD_STORE_IDENTITY`, in the user's own environment settings, never in a file in the repository and never in a log. It also puts the laptop's request (its name and public key) on the store repository's device branch.
2. On the Mac, an approved device, run `npx hitld store device ask`. It puts the laptop's request to the owner as a decision only the owner's own answer settles.
3. The owner approves it after comparing the public key's fingerprint on both machines.
4. On the Mac, push the store once more (`npx hitld store push`), so the next push is encrypted to the laptop too.
5. On the laptop, set the store remote outside the repository (`npx hitld store remote set`; the address never goes in `policy.json` or any committed file), then `npx hitld store pull`. Check with `npx hitld store status`: this device approved, nothing due.

### IDs from the second machine's block

The laptop allocates item IDs from its reserved block, as `AGENTS.md` says. Set `HITLD_ID_BLOCK=second-machine` in the laptop's environment before any `hitld work new`. Never pick a number by hand.

### The hitld patch

The Mac ran hitld rc.1 with a local patch (the store listing, the ID and claims scans, the locks, the guard cache, the dependency graph). CS-1982 merged it as a checked-in pnpm patch: `patches/human-in-the-lead@0.1.0-rc.1.patch`, with its `patchedDependencies` entry in `pnpm-workspace.yaml` and a note in `patches/README.md`. `pnpm install --frozen-lockfile` applies it on the laptop; there is no reapply step. Drop the patch when a hitld release carries the fixes. CS-1982's report left one question for the owner: the patched guard cache keys a file's verdict on its size, modification time and inode. File it as a decision if it isn't filed yet.

### The lease

orch-11 holds the run lease on the Mac and renews it until the move. At the move, the Mac's last steps are, in order: let any running train finish, `npx hitld run checkpoint --session orch-11`, `npx hitld store push`, then end orch-11's session (it stops renewing).

On the laptop, after `store pull`:

1. `npx hitld run status` shows the lease. When it says expired or free, go on.
2. If it still shows orch-11 and the Mac's session has ended, the chief of staff runs `npx hitld run retire` on that word.
3. The successor takes the lease with `npx hitld run resume --session <the new session's name>`. It reconciles in-flight work and prints the hand-over summary. Nothing should be in flight: the wind-down started no work after CS-1982 and CS-1983.

## 2. Tools to install

From public sources only. Versions are the floors the repository pins or checks.

| Tool | Version | Where from | What it is for |
| --- | --- | --- | --- |
| Node.js | 24.15 or later (25 works) | nodejs.org | Everything: tests, builds, Dyno, hitld. |
| pnpm | 11.12.0 or later, the version `packageManager` names | `corepack enable pnpm` on Node 24; on Node 25, `npm install --global corepack`, or `npm install --global pnpm@11.12.0` | Installs. Packing and staging a release stay npm's. |
| Git for Windows | current | git-scm.com | Git, and Git Bash for shell scripts and npm scripts (below). |
| Python 3 | current 3.x | python.org | `scripts/frameFixtures.py` regenerates the reference-frame fixtures (with pyerfa); the tests themselves read committed fixtures and need no Python. |
| Rust, through rustup | the toolchain in `cesium-runtime/rust-toolchain.toml` (1.100.0, minimal profile, with `wasm32-unknown-unknown`) | rustup.rs | cesium-runtime's crates. rustup reads the pinned file and installs that release and the target on first use. Then, once, in `cesium-runtime/`: `cargo fetch --locked`, and the header generator's fetch the runtime README lists. |
| A C toolchain | Visual Studio Build Tools (MSVC), with the "Desktop development with C++" workload | visualstudio.microsoft.com | Rust's default Windows target links with MSVC, so `link.exe` must be on `PATH`: run builds from a Visual Studio developer shell. `npm run runtime:c` builds the C library and its test program with `cl`. Both are untested on Windows: the runtime README says the MSVC path in `scripts/ctest.mjs` has been written and read, not run. |
| Slang's `slangc` | 2026.22 | Slang's GitHub releases (shader-slang/slang) | Engine shaders (`npm run shaders`, `npm run shaders:check`). Set `SLANGC` to the full path of `slangc.exe`. |
| A Chromium-based browser | current | Microsoft Edge ships with Windows | Lab (`dyno lab`) and Dyno's browser runs. Lab drives Edge by default (`BENCH_CHANNEL`, default `msedge`). |

Notes:

- The cesium-runtime README's build uses cargo and the repository's own scripts (`npm run runtime`, `npm run runtime:check`). It doesn't call for `wasm-bindgen-cli`; install it only if a later item's README says so.
- The header generator is cbindgen, pinned in `cesium-runtime/tools/cbindgen`. It is MPL-2.0, and that is fine: a build tool that only generates files may be MPL (`AGENTS.md`, owner, 2026-12-05). None of its code is in the library or the header.
- `npm run test:data` needs the setup store (`npm run setup`; the data stays outside the repository, at `FRAMES_DATA_DIR`) and cargo too: CS-1928's ephemeris test runs `cargo run --offline --locked`. Run `cargo fetch --locked` in `cesium-runtime/` first so the offline run finds its crates.
- Some npm scripts set variables POSIX-style (`FRAMES_DATA=1 vitest run test/data`, and `hitld:setup` uses `$(…)`). Windows' default script shell (cmd) can't run them. Point npm and pnpm at Git Bash in the user's own npm settings (`npm config set script-shell "<Git's bash.exe>"`), not in the repository's `.npmrc`. This is untested on the laptop: check `npm run test:data` once after setting it.
- `cesium-runtime/scripts/math-cross-build.mjs` runs an x86_64 arm under Rosetta on a Mac. On the laptop the native build is x86_64, which also gives the seeded check its first run on a real CPU with AVX and FMA (the runtime README says that run hasn't happened yet).
- A fresh clone builds and tests with one command: `pnpm install --frozen-lockfile && pnpm run build && pnpm test`. CS-614's fresh-clone check passed on the Mac at `64fbb748c7`; nobody has run it on Windows yet. Run it once on the laptop before the first train, and record what fails.
- CS-1751 (on its branch, unreviewed) makes the affected-tests gate start npm through `node` and npm's own script on Windows. Until it merges, the gate's data step may fail to start on the laptop.

## 3. The parked branches

Every unmerged `hitld/CS-*` branch from this run, checked with git and the unmerged-branch check at the move. "Owner merge" means the branch touches an owner path or adds a dependency, so it waits for the owner's merge decision under the merge-on-green rules (`AGENTS.md`, "Runs and merges"). Trains and Lab runs named here are the ones that already ran on the Mac. Section 4 gives the order.

### Merged during the wind-down

Each landed on main as one replay commit (`CS-<n>: replay of …`). Their worktrees go; their branches stay.

- Before the note was first written: CS-1743, CS-1645, CS-716, CS-1744.
- Since: CS-1982 (the hitld patch), CS-1746, CS-983 (Lab verdicts, CS-1950 answered), CS-1745 (CS-1951 answered), CS-1909 (the owner's merge A), CS-1907, CS-738, CS-1748, CS-1193, CS-218, CS-305, CS-772, CS-1804, CS-1941, CS-1928, CS-1798, CS-1437 and CS-1511.

What their merges left behind, all filed on main:

- CS-983 makes `dyno lab` exit 1 on a failing suite. Four suites are red on main on Apple (models, globe, lod, rayIds); CS-1991 (planned) holds known-red rows at a ceiling, and CS-1992 to CS-1994 own three of them.
- CS-1745's loader moves into `@cesium/crs`: CS-1986 (planned).
- CS-218's follow-ups: CS-1995 to CS-1998. CS-305's: CS-1999. CS-1928's: CS-2000. CS-1941's: CS-2002 (the Arrow C export, when a host asks).
- CS-1798's answers (Q1 to Q3) added a done-when to CS-1843 and CS-1848: the session runs every index round.
- CS-1437 merged on green (Lab parity, selection and lod identical to the base); its measurement was marginal. Two measurement-only branches came from its executor: `hitld/CS-1437-bench-before` and `hitld/CS-1437-opt3`. Never merge them; delete them through the branch-delete steps (section 6).
- CS-1511 merged on the owner's merge decision, retrained on the day's main. Its Lab against the base: ten suites matched (models, lod and globe red on base and replay alike, CS-983's known reds); tileset and instances hang on main (CS-2001). `dyno suite images` answered "new" everywhere (section 5).

### Green, waiting on an owner decision

| Branch | Tip | Waits on | Next step |
| --- | --- | --- | --- |
| CS-1326 (`text-shaping-jobs`) | `9564c04e9a` | CS-1897 (merge, with harfrust and read-fonts), CS-1898 (the module grows to about 1 MB), CS-1899 (default font and the committed Noto Sans subset), CS-1900 (an advisory check for the runtime's crates in CI). New third-party crates that parse content: an owner merge. Its train passed on the Mac. | On the answers: merge main in, rebuild and check the module, a scoped re-review of the merge, then replay, train, merge. |
| CS-57 (`naga-pinned`) | `022a2752b5` | CS-1901: merging the pinned naga with its CI steps (`.github` is an owner path), and how to close the item; CI would fetch pinned crates and run their build scripts. Its train passed. | On the answer: merge main in (naga is at 31.0.1 on main since CS-1909), rebuild and check, a scoped re-review, train, merge. Two claim branches exist for it (`hitld/CS-57-naga-pinned` and its merge-check); `work claims` shows it as double until it merges. |

### Answered, needs main merged in

**CS-1947** (`changeset-standard-bodies`, tip `b9c5c16684`). Fix round done (a Mesh patch now replaces its coordinates as a closed set; mutation-tested); no train yet. The owner answered both questions: the experimental API change as built (A, recorded in CS-102's notes), and JSON-FG A, filed as CS-1987 (proposed, starts once a second reader or writer wants JSON-FG). Next: merge main in, a scoped re-review of that merge, then replay, train, merge.

### Green, merge on green

**CS-771** (`seam-bypass-plants`, tip `441896fef6`). Green, test only. Left out of an earlier train when the import-boundary scan failed against main's newer edges; updated against main since, but main has moved again. Next: remake its replay on main's tip; if the scan fails on new edges, trace them and update the grandfathered list; then train and merge.

### Reviews still to run

| Branch | Tip | State | Next step |
| --- | --- | --- | --- |
| CS-1751 (`affected-tests-windows-npm`) | `41f80962a3` | Done; not reviewed. Proven only by a faked-platform test. | Sonnet review, then the Windows run its report asks for: `node scripts/affectedTests.mjs --files packages/frames/src/index.ts` on the laptop, which should start npm as `node` plus npm's `npm-cli.js`. Then train and merge. |

### Older branches, not in this queue

These branches predate this wind-down. Their items are `planned` on main (unclaimed there), and all but CS-166 are on the start hold. Keep the branches for reference.

- CS-1172 (`work-board-quiet`, tip `2df37591f0`): the owner answered merge as partial (CS-1250 A), but it was never replayed. CS-1193, which it needs, has merged. When the hold lifts: merge main in, a scoped re-review, train, merge as partial; part 5's measurement stays open.
- CS-1395 (`data-test-load`, tip `5b767693a8`): its claim only, no work. It owns the data tests' failures under load (`framesExplorerScenarios`' dish-tracks fails on main too). Start it fresh when the hold lifts.
- CS-1640 (`watertight-build`, tip `20551e4f7c`): a spike build, not for merging. Its pure parts merged as a partial from `hitld/CS-1640-watertight-seams`; the measurement is left. It is the base CS-1734 builds on.
- CS-166 (`cliff-band-acne`, tip `cbd5764fc4`): this tip merged as a partial (the unmerged check lists it only because its replay's subject isn't in the usual form). CS-1293, which it needs, is answered. The rest starts fresh from main.
- CS-554 (`tiles-seam`, tip `56f3d65b75`): split by the owner; it needs CS-552, CS-847, CS-553 and CS-1662. Held.

Partly merged items keep their claim branches: CS-1471 (its webpack decision is with the owner) and CS-1775.

Before the first start on the laptop, re-run the unmerged-branch check (section 6) and compare its list with this section.

## 4. The queue order for resuming

One order. Within each step, top to bottom.

1. **Finish what is green.** CS-771, then CS-1751 once its review and Windows run pass.
2. **Answered items.** CS-1947: merge main in, re-review, train, merge.
3. **Owner-answer-blocked items, as answers come.** CS-1326 (CS-1897 to CS-1900), then CS-57 (CS-1901). Both rebuild the runtime module: one at a time.
4. **The ready list, by chain depth to CS-530 (alpha.1).** Rank ready items by the longest chain of open items from each up to CS-530, not by `hitld ready`'s whole-graph order. `chain.mjs` from the transfer folder does it, and is plain Node:

   ```sh
   npx hitld work query > all.json
   npx hitld work query --ready > ready.json
   node chain.mjs all.json ready.json CS-530
   ```

   Its top at the move, leaving out the branches above: CS-1325 and CS-1920 (depth 7); CS-261, CS-1451, CS-1841, CS-1916, CS-1957 and CS-1958 (6); CS-811, CS-882, CS-1687, CS-1828, CS-1948 and CS-1953 (5); CS-36, CS-977 and CS-1799 (4). CS-1958 (third-party notices for the runtime module: pxfm, Rust's std and compiler-builtins) has to land before the first release.

5. **New work at the move, not started.**
   - The texture-pool build work. The owner answered CS-1743's two questions: CS-1984 "Pool A: two arrays" (globe imagery reaches past one texture array through two arrays behind one sampling function) and CS-1985 "(a) Merge two tables" (the BRDF table and the sun's light table become one 2-layer texture array, so custom shaders keep two texture slots). The build item isn't filed yet: the main session files it under CS-17, after `docs/design/texture-reference-pool.md` section 8. CS-1262 (an ancestor's imagery past the byte budget, recommended B) is open with the owner.
   - The gallery's orthographic views: milestone CS-1988, in alpha.1, with CS-1989 (an orthographic gallery example) and CS-1990 (existing examples gain an orthographic view). Both are ready now that CS-218 merged (depth 2 in the ranking).

**Start holds.** CS-1325 and CS-1327 wait on CS-1793; CS-1793 is done on main now, so check their briefs against main before lifting the hold. CS-1687 and CS-261 are held. CS-977 waited for CS-1511 (it moves core exports CS-1511 also touches); CS-1511 has merged, so brief it against main. The full hold list is the start-hold file in the transfer folder; an item leaves it when the owner or the orchestrator lifts it, and the change is logged.

## 5. The process

`AGENTS.md` has the rules: its "Runs and merges" section (merge on green, the docs fast lane, reviewers' fixes, the green file), "Measuring" (Dyno runs, browser tabs, flake proofs), "Design" (patch chains, the scope fence), and "Testing cadence" for the machine locks and the train's gates. This is the order a run follows, and what the Mac taught.

1. **Claim.** Every item's branch starts with its claim commit (`npx hitld work claim CS-<n> --dispatch <dispatch ID>`), made in a worktree that `npx hitld env setup --dispatch <ID> --item CS-<n> --slug <slug>` creates from main's tip.
2. **Brief.** Why now, the model, what to read, the done-when, the checks, the decision addenda that apply, the handbook tab to update, and the report's path.
3. **Executor.** One session per item, which ends by writing its contract report.
4. **Fresh review.** A new session reads the branch's diff and the report: Opus for design, security or risk; Sonnet otherwise.
5. **Fix round**, then the **green file**, written only after the review has returned and been read.
6. **Replay.** The branch squashed onto main's tip as one commit on `hitld/CS-<n>-merge-check`, in its own merge worktree. A conflict stops here with nothing committed; the fix is merging main into the branch.
7. **Merge train.** Replays stacked on main's tip, with the gates `AGENTS.md` lists. A failure is rerun alone once to tell load from a real failure. When cesium-runtime changes, the train also runs `npm run runtime:check`.
8. **Merge.** Main fast-forwards to the replay; the work check runs; the views are regenerated; the item's worktree and replay worktree are removed. Branches stay.
9. **Owner questions** become decision items, filed by the main session in the main checkout.

**Lessons from the Mac's last day:**

- Remake a replay right before each train. A replay built on an older main fails to stack ("its replay doesn't apply on the stack").
- A merge of main into a runtime branch rebuilds the module: `npm run runtime`, then `npm run runtime:check`, and commit the module with the merge.
- Branches that add a runtime crate conflict in `cesium-runtime/README.md`'s padded table and in the handbook architecture tab's source list. Resolve by hand until CS-2003 (proposed) turns both into one line per crate.
- `dyno lab tileset` and `dyno lab instances` hang past 20 minutes on main with no result file. Merge Lab checks leave them out until CS-2001 is fixed.
- The Mac had no approved image baselines, so `dyno suite images` answered "new" for every scene and could tell nothing. The laptop needs baselines made on main (`--purpose baseline`) before image checks mean anything. That is the owner's call to start.

**The chain lock.** One main-moving job at a time. Trains, gap jobs (merges and decision filings that commit to main) and the chief of staff's commit hold all take the same lock.

- Trains go first, but the lock has no queue order. A gap job takes the lock right after a named train ends, so merges and filings aren't starved behind a long line of trains.
- The chief of staff's commits go in a hold: the orchestrator takes the lock after the current train and releases it when the chief of staff says "commit in" (or after three hours). No train moves main while the chief of staff commits, and nobody merges while their uncommitted tracker files sit in the main checkout.
- Never merge while a train holds the lock. A failed replay stops that train's start.
- A stopped waiter can leave a marker behind that blocks other jobs; clear it when stopping one.
- Never edit a claimed item's file on main: its branch closes the same file.

**Dyno's quiet bar.** The owner's ruling (2026-12-05, until CS-1917 lands): the GPU quiet bar counts for measurements. No brief loosens it. On the Mac, the operating system's animated wallpaper held the GPU and stalled the hold for hours; check your own browser tabs first, then the wallpaper and screensaver. Whether Dyno reads the laptop's GPU load correctly is unchecked: confirm `dyno status` says quiet with nothing running before the first measurement.

## 6. The helper scripts

The Mac's helper scripts stay out of the repository: they are macOS zsh, and the repository is public. Reference copies travel in the transfer folder. On the laptop there is no `claude` command line, only the desktop app, so nothing can start a headless executor. The table says what each script did and what replaces it.

| Script | What it does | On the Windows laptop |
| --- | --- | --- |
| `start-executor.sh` | Starts one headless executor (`claude -p`) in the item's worktree from its brief, with a long-lived sign-in token from the operating system's credential store, and waits for it. | No equivalent. The chief of staff or the orchestrator starts a desktop-app session per item in its worktree, with "Read the brief at `<path>` and follow it" as its first message. The app's own sign-in replaces the token. |
| `run-queue-mixed.sh` | Works through a queue file in order, starting or resuming executors while fewer than the cap are alive, skipping items on the start hold, waiting while Dyno's quiet hold stands. | The orchestrator keeps the queue in its own notes and starts desktop sessions up to the cap. The cap and the holds are the same rules. |
| `ledger-start.sh` | Records an executor's start in hitld's ledger (`hitld ledger append`, a logged event). | Run the same `npx hitld ledger append` by hand at each start; it is plain Node. |
| `lease-renew.sh` | Renews the run lease every 30 minutes (`hitld run checkpoint`). | The orchestrator checkpoints on each wake, or a scheduled task in the desktop app does it. |
| `make-replay.sh` | Squashes a branch onto main's tip as one replay commit on `hitld/CS-<n>-merge-check`, in a merge worktree, with a branch check before the commit. Stops on a conflict. | Plain git: port to bash for Git Bash, or run the steps by hand. Keep the guards: stop when changing into the worktree fails, and check the branch before committing. Run it right before each train. |
| `train-gates.sh` | Runs a merge train: stacks the members' replays in a batch worktree, installs, builds and runs the gates, each step logged, a failure rerun alone once. | Port to bash, or run the steps by hand under the `cpu-heavy` lock (`npx hitld env lock`). The gate commands themselves are Node and run on Windows. |
| `run-chain.sh` | Runs one train or gap job at a time under the chain lock, after Dyno's pause allows it; trains mark themselves waiting so cheap jobs don't take the lock ahead of them. | A directory lock in the orchestrator's state folder works the same from Git Bash (`mkdir` is atomic). Process checks (`kill -0`, `pgrep`) become PowerShell's `Get-Process`, or hitld's own locks. |
| `gap-run.sh` | Takes the chain lock right after a named train ends, runs a script of merges and filings, then releases it. | As `run-chain.sh`. |
| `hold-for-cos.sh` | Takes the chain lock after a named train for the chief of staff's commits; releases it when a marker file says "commit in", or after three hours. | As `run-chain.sh`. Or simpler: the orchestrator holds merges while the chief of staff commits, and the chief of staff says when they're in. |
| `merge-item.sh` | Replays a branch onto main's tip, checks the patch, fast-forwards main, runs the work check, regenerates the views, logs the merge and releases the dispatches. Stops at the first failing step. Refuses while files are staged in the main checkout or `index.lock` exists. | Port to bash, or the steps by hand. Every step is git or `npx hitld`. |
| `branch-delete.sh` | The one way to delete a branch: writes an archive ref at its tip first (`refs/hitld/archive/<branch>-<time>`), refuses while a worktree has it checked out, and refuses an unmerged branch without the owner's recorded yes. | Port to bash; plain git. Never delete a branch by a bare `git branch -D`. |
| `save-results.sh` | Before a worktree is removed, copies its Lab and bench result files into the main checkout's `bench/results` without overwriting. Dyno's Lab runs land only in the worktree that ran them until CS-401. | A short PowerShell `Copy-Item` (skip existing files) or Git Bash `cp -n`. Run it before every worktree removal. |
| `lab-compare.sh` | Runs each Lab suite alone, on the replay's base and on the replay, each under the `gpu` lock with a 20-minute cap (a hung run is stopped and reported, never retried), then compares the result files. It picks each file by its recorded commit, since a replay's result file also names its parent. | Port to bash or PowerShell. Keep one suite at a time, the cap and the pick by recorded commit: a ten-suite run once hung for hours with the browser idle. Leave out tileset and instances until CS-2001 is fixed. |
| `heavy-job-gate.sh` | Waits until none of the orchestrator's heavy jobs (suites, builds, type checks, cold-start runs) is running, honoring quiet requests. Reads the process list. | `npx hitld env lock --resource cpu-heavy --dispatch <ID> --wait` replaces it, with its unlock in the same command; heavy jobs queue on the lock instead of on the process list. |
| `unmerged-check.sh` | Lists `hitld/CS-*` branches whose item is done or in progress while main has no replay of the branch's current tip. Read only; run on every wake and before choosing starts. | Port to bash; plain git. |
| `chain.mjs` | Ranks ready work by chain depth to a root (CS-530). | Runs as is: plain Node. |

Smaller ones in the transfer folder (`with-lock.sh`, `class-ok.sh`, `dyno-pause-watch2.sh`, `quiet-watch.sh`, `file-owner-question.sh`) wrap hitld's locks, the start hold, Dyno's pause and decision filing. Their jobs fold into the rows above: hitld's `env lock`, the start-hold file, `dyno status`, and `hitld work new --kind decision` in the main checkout.

The Mac-only parts and their replacements: the stored sign-in token becomes the desktop app's sign-in; `ioreg`'s GPU reading becomes `dyno status`; `setsid` and background `claude -p` become desktop sessions; `pgrep` and `kill -0` become `Get-Process` or hitld's locks and `npx hitld env status`.
