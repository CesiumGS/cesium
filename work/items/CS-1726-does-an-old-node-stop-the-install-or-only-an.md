---
id: CS-1726
title: Does an old Node stop the install, or only an old pnpm? (CS-1700, pnpm's engineStrict)
kind: decision
state: done
created: 2026-12-01
project: CS-609
decider: owner
answer: "A: pnpm stops, Node warns (Recommended): Nothing that works today breaks; an old pnpm is refused; Node below 24.15 or 25 gets a warning."
answered_at: 2026-12-02T06:34:32Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1700's review found that pnpm's `engineStrict` also enforces every dependency's `engines.node`. Node 25 would fail to install: vitest 5.1.0 and 15 `@changesets` packages list `^22 || ^24 || >=26`, and so does `ini` 7. Node 24.0 to 24.14 would fail too, because eslint-plugin-jsdoc and its parts need 24.15 and naga-wasm needs 24.12. AGENTS.md documents a Node 25 path, and CI's matrix includes "current".

## Options and recommendation

- A. Drop `engineStrict` and keep `engines.pnpm` `>=11.12.0`: pnpm refuses an old pnpm by itself. Set `engines.node` to `>=24.15` as a warning. Node 25 keeps working.
- B. Keep `engineStrict` and `engines.node` `>=24.15`. Node 25 is declared unsupported, AGENTS.md and the README change, and CI pins "current" to an even release.
- C. Keep the engines advisory and add our own root-only install check, a script key that runs code.

Recommended: A.

## Answer

A, in the front matter. The owner first asked "don't understand the tradeoffs here, might node 25 not work?", and chose A after the explanation: Node 25 works today, and only strict mode would block it.
