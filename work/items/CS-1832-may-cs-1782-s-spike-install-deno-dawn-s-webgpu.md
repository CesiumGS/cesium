---
id: CS-1832
title: "May CS-1782's spike install Deno, Dawn's webgpu package and Electron in its own folder?"
kind: decision
state: done
created: 2026-12-05
project: CS-1456
decider: owner
answer: "Yes, all three: Deno 2.9.8, Dawn's webgpu 0.6.2 and Electron 45.6.1, for the spike only, in spikes/native-webgpu/'s own package.json, never in a repository manifest."
answered_at: 2026-12-05T07:45:09Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1782 (2.0 on a native WebGPU) is a partial: Electron 45 ran the translucency gallery and seven Lab parity suites with no failures (410 of 414 numbers identical to the browser's; the other four move with Dawn's build), and Node loads @cesium/core but has no navigator.gpu. Deno and Dawn aren't installed. May the spike install Deno 2.9.8 (dl.deno.land or Homebrew) and Dawn's `webgpu` 0.6.2 from npm, in `spikes/native-webgpu/`'s own package.json with `--ignore-workspace`, never in a repository manifest, and optionally Electron 45.6.1 there too?

## Options

- Yes, Deno and webgpu (recommended).
- Yes, all three.
- No installs.

## Answer (the owner, 2026-12-05)

"Yes, all three". The spike installs all three in its own folder only. Its second question, which native host carries 2.0's native viewer, comes to the owner after these runs.

## Note (2026-12-05, Electron's binary)

After the fact: Electron's npm package fetched its binary zip from Electron's GitHub releases through its own install script (pinned to the version, checksum-verified), run by hand because pnpm 11 skips install scripts. Asked whether this answer covers that second download, the owner said "Yes, covered". The spike's README and report name the source.
