# Patches to dependencies

pnpm applies each patch listed under `patchedDependencies` in
`pnpm-workspace.yaml` on every `pnpm install`, and writes its hash into
`pnpm-lock.yaml`, so `pnpm install --frozen-lockfile` patches the same way on
every machine (CS-1982).

## human-in-the-lead@0.1.0-rc.1.patch

The owner's local patch to human-in-the-lead (hitld) v0.1.0-rc.1, approved from
2026-11-24 to 2026-11-28. It replaces six files and changes nothing else. Each
change keeps the output the same and makes the command fast enough to use on
this repository (hundreds of branches and places). Files are under
`core/lib/`; issue numbers are on arobison/human-in-the-lead.

- `store/store.mjs` (upstream issue #603): `store.list` walked the whole private store, which holds every worktree and its `node_modules`. It now walks only its prefix's folder.
- `tracker/files/tree.mjs` (upstream issue #342): ID allocation and claims ran one `git ls-tree` per branch. Every ref's `work/` is now read in one `git cat-file` batch per tree depth, and each distinct blob is parsed once.
- `tracker/files/ids.mjs` (upstream issue #342): The same batching for taken numbers.
- `env/locks.mjs` (upstream issues #656 and #657): A holder that asks again for a lock renews at once instead of queuing behind its own waiters (CS-810's self-deadlock). A resource can have N slots (`cpu-heavy`). A benchmark drains `cpu-heavy` and `gpu` and runs alone.
- `guard/classification.mjs` (upstream issue #688): `work check`'s tree guard read and decoded every file git sees on every run. It now keeps a verdict per file in the worktree's git directory (`hitld-guard-cache.json`), keyed by size, mtime, inode and the rules.
- `tracker/files/graph.mjs` (upstream issue #694): The graph parses each milestone once and answers `constraintOf` and `contributesTo` from an index.

The patch's own test, `locks.test.mjs`, is not shipped. It lives with the
local patch.

Drop the patch when a hitld release has these fixes: remove the
`patchedDependencies` entry, delete the patch file, and move the
`human-in-the-lead` pin to that release.
