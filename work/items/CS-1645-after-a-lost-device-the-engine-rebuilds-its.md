---
id: CS-1645
title: After a lost device, the engine rebuilds its render context on the replacement and keeps suspended the stages that were live with a lifted loop check
kind: work
state: done
created: 2026-11-29
project: CS-8
needs: [CS-1459]
claimed_by: orch-11-CS-1645
---

## Done when

- After a lost device, the engine rebuilds its render context on the replacement device.
- Stages that were live with a lifted loop check (section 4.5 of `docs/design/wgsl-input.md`) stay suspended, with `enabled` on custom shaders and styles and `Engine.suspended` saying why.
- CS-602's device-loss tests cover it.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F5), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

CS-58 needs it before it ships the lift (CS-1537 D).

## Questions for the owner

Both are the owner's (`hitld rights who`: public commitment, and blast radius across core and ui), and no precedent matches.

**Q1. The API for a loss.** What a host gets is public, and hosts will depend on it.

- **A, as built.** `Engine.suspended` lists what a loss turned off and why; `CustomShader.enabled` and `FeatureStyle.enabled` turn them back on; `Engine.errors` names each world made on the lost device. A style's entry in `Engine.suspended` holds the style's internal custom shader (`FeatureStyle.shader`), not the style.
- **B, an event, with `Engine.suspended` as its detail.** For example "context restored", fired once the replacement's render context is made. Its benefit: hosts get a public signal that the replacement is ready, so they don't remake worlds during the rebuild window, where a new world is made on the lost device's context and is stale again.
- **C, as A, marked `@experimental`,** as `pipelinesReady` shipped, so it can change without a major bump.

Recommendation: B. It closes the rebuild window that A leaves to hosts, and it costs one event; mark it `@experimental` until Q2 is answered.

**Q2. The behavior after a loss.**

- **A, as built.** Every world made before the loss stays dark, the Globe's included, until the host makes its content again in a new world. The Viewer in `packages/ui` doesn't do that, so a Viewer page draws nothing after a loss.
- **B, the engine restores what it owns.** Tilesets and the Globe restart in place on the replacement; host meshes are dropped, and the host adds them again. This is most of the follow-up work below.

Does CS-58 (lifting the loop check) need that follow-up first? Section 4.5 of `docs/design/wgsl-input.md` starts from the premise that a hang under the lift must not leave the engine dead, and under A a Viewer page is dark after one.

Recommendation: B, and yes, CS-58 needs the follow-up first.

## Proposed follow-up

For the main session to file (kind work, project CS-8). It needs the decision on Q2 and stays proposed until then.

- **Title:** "After a lost device, the engine's own content draws again on the replacement."
- **Scope:** the Viewer (`packages/ui`) remakes its own worlds after a loss; height captures (`Engine.addHeightCapture`) are made again on the replacement; under Q2's B, tilesets and the Globe restart in place and the host is told which meshes to add again.
- **Done when:** tests in `test/deviceLoss.test.ts` show each of these on fake devices.

## Result

- **CS-1936 B** (owner, 2026-12-05): `Engine.onContextRestored(listener)`, `@experimental` until CS-1937 (what draws after a lost device) is answered. It calls the listener once per successful rebuild, after the replacement's render context is in use, with a snapshot of `Engine.suspended` as its argument. It isn't called at first start, nor when recovery stops after a second loss within 60 seconds, where the host sees `Engine.errors` only.
