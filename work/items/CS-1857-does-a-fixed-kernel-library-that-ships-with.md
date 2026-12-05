---
id: CS-1857
title: "Does a fixed kernel library that ships with cesium-runtime fit the rule that no custom shaders go through it?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Only via wgpu: the runtime's own fixed, trusted kernels may run only when the runtime runs them itself on a device the host shares; it never hands shader source to a host"
answered_at: 2026-12-05T08:11:12Z
answered_via: question-tool
answered_by: owner
---

## Question

The owner's rule from CS-1778: no custom shaders go through cesium-runtime to the renderers. Under CS-1853's direction (the owner, 2026-12-05: "Runtime drives GPU"), the runtime ships its own fixed, trusted GPU code: a GPU interpreter that runs each compiled style as data, and fixed kernels for collision, aggregation and the like, run on the host's device through wgpu, or handed as portable shader source to a host that won't share its device. Content never supplies shader code, and no shader is generated from a style. Does a fixed kernel library that ships with the runtime fit the rule?

## Options

- Yes, fixed kernels OK, run by the runtime or handed to a host as source (recommended).
- Only via wgpu: fixed kernels run only by the runtime itself on a shared device.
- No GPU code at all: the runtime stays CPU only.

## Answer (the owner, 2026-12-05)

"Only via wgpu". The runtime's fixed, trusted kernels run only when the runtime runs them itself, through wgpu, on a device the host shares. It never hands shader source to a host. A host that won't share its device uses the runtime's CPU path. CS-1853's design follows this, and drops its portable-source adapter.
