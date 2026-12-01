---
id: CS-1705
title: "Dyno's Docs page opens on a fresh clone and on Windows: its generated data builds on demand, and the export's privacy check runs on Windows"
kind: work
state: done
created: 2026-11-30
project: CS-389
claimed_by: orch-11-CS-1705
---

## Done when

- On a fresh clone with no `handbook/generated/` (it's git-ignored), the Docs page opens. `handbook/src/data.ts` no longer fails on a static import of `../generated/data.json`: the page gets its data where the server builds it on the first Docs visit (CS-1145's design), and it shows a "building the figures" state with progress until then, never a console error and a blank page.
- If the build fails, the page says why and how to retry, or which command to run (`node scripts/handbookData.mjs`).
- The export's privacy check (`bench/suite/docsExport.mjs`) runs on Windows. Today it spawns `npx.cmd` without a shell, which Node 24 refuses there. The spawn works on Windows and macOS, and a test covers the command it builds per platform.
- A test runs the Docs page's data path in a fixture with no generated data and checks the page reaches its content. It's checked on the executor's own Dyno server, from a fresh worktree, never 5190.
- The other spawns in the Docs path are read for the same Windows issue, and the report lists each.

## Notes

The owner, 2026-11-30, on the Windows machine (a fresh clone): "also the docs page doesn't seem to open in dyno", then "gives a console error about ../generated/data.json". On the Mac the page opens, because `handbook/generated/data.json` exists from earlier builds. The chief of staff also found the `npx.cmd` spawn while reading the code.

Not decided here: the handbook's content and tabs; the per-item fragments (CS-1411).

## Note (2026-11-30 night, why the data script fails on Windows)

The owner, going to bed: "i saw a bunch of errors as it ran that script, see if you can figure it out from reading the script here". On the Windows clone, `node scripts/handbookData.mjs` never wrote `handbook/generated/data.json`. The cause is line endings. `.gitattributes` is `* text=auto` (only `package.json` is pinned to LF), so git for Windows checks text files out with CRLF. A read-only sweep found, and the chief of staff checked in the source:

1. **Certain, and it stops data.json:** `readSurface` (`scripts/handbookData.mjs`, around line 82) splits `api/surface.txt` on `"\n"`, so its header line keeps a `\r` and it throws `api/surface.txt: unexpected header`. This is the first read in `generate()`, before the build.
2. **Certain, wrong data with no error:** `frontMatter` (`scripts/handbookContent.mjs`, around line 26) matches `^---\n`, so with CRLF every work file's front matter reads as `{}`. Project states come out wrong.
3. **Possible, not Windows-specific:** on a machine without `~/.cesium-bench/fonts/InterVariable-4.1.woff2`, `provideFont` fetches Inter from rsms.me with an exact size and hash, before data.json is written. No network, a proxy (Node's fetch ignores `HTTPS_PROXY` unless `NODE_USE_ENV_PROXY=1`), a redirect or a newer file there makes it throw.
4. **Can't tell:** `preserveModulesRoot` in `scripts/build/library.mjs` gets a backslash path, which Rolldown may not strip on Windows.
5. **Certain, after data.json:** the export's `npx.cmd` spawn, already in this item.
6. **Certain, outside the Docs path:** `scripts/build/pack.mjs` runs `execFileSync("npm", …)` without a shell, so the full `npm run build`'s packed checks fail on Windows (`npm.cmd`).

Added to the done-when:

- Every reader of a checked-in text file on the Docs path (`api/surface.txt`, work files, and the others the sweep lists) accepts CRLF. A test feeds each a CRLF copy.
- data.json is written even when the font can't be fetched: the font is provided after it, or its failure is a warning with the command to retry.
- `scripts/build/pack.mjs` and any other `npm`, `npx` or `.cmd` spawn in the build work on Windows, by running node with the tool's script or with a shell and fixed arguments, so a fresh Windows clone's `pnpm run build` passes.
- If the item can run Windows paths only by reading, the report says which lines it couldn't exercise.
- `test/docsPlugin.test.ts` (CS-1145's) is hermetic: it gets an injected fake `dyno status` instead of the machine's live one, and keeps the busy case. Today it fails whenever a measurement is waiting (train PPP, 2026-12-01, on main too).

For the owner in the morning: whether to also pin line endings repository-wide (`* text=auto eol=lf` in `.gitattributes`). That changes every Windows checkout, so it's the owner's call. This item makes the readers tolerant either way.
