---
id: CS-1247
title: "What time should user shaders see: the rebased shader clock, or a monotonic engine time?"
kind: decision
state: done
created: 2026-11-24
project: CS-14
decider: owner
answer: A
answered_at: 2026-11-25T22:37:45.366Z
answered_via: question-tool
answered_by: owner
---

> **Decision for the owner.** Source: CS-121 (the signed transition word and the hourly clock rebase), relayed by orch-11 (2026-11-24). It is a public contract. Filed 2026-11-24.

## Background

Precision near the hour mark needs a rebase. CS-121 made a reversible call: `Engine.time` and `SourceClock.wallSeconds` stay monotonic, as seconds since the engine started in float64, and only the shader clock rebases. CS-121 carries on with A, documented, until this is decided.

## Options

- A. The rebased shader clock (`fsInput.time`, `vsInput.time`, `${view.time}`). It is precise, but drops by 3,600 s once an hour. An animation whose period divides 3,600 s runs on unchanged; others can read `Engine.time` through a uniform.
- B. A monotonic time user shaders own, fed from `Engine.time` in float32. It only counts up, but loses precision with uptime: a 0.06 s step after 11 days, and 1 s after about 3 months. It isn't a one-function change: the view block's time (`view.time.x`) is both the user-shader and style time and the clock every geomorph transition and imagery fade is compared against (`surface.slang`, lines 821 and 2423). So B needs a separate time field in the view block for user shaders and styles (`fsInput.time`, `vsInput.time`, `${view.time}`), while the transitions stay on the rebased clock. Corrected by orch-11, 2026-11-24.

**Recommendation (the executor's):** A.

## The owner's answer, as given (2026-11-25)

The owner asked "any reason not to go straight to the IR third way?", then answered "Yes, IR time inputs". So user shaders and styles get time only as declared IR viewer inputs: phase over a declared period, and elapsed time since a declared start, each computed in float64 on the CPU every tick. They arrive through CS-1407 (the IR composition design) and CS-1403 (CustomShader takes IR only). The engine's own transitions keep the internal rebased clock. Today's `fsInput.time`, `vsInput.time` and `${view.time}` are interim and experimental, not a public contract, and are removed with the direct shader inputs in CS-1403. The front matter records A because the engine keeps the rebased clock until then; B (a monotonic float32 time) is not taken.
