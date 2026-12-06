---
id: CS-1652
title: cesium-runtime and Cesium Native have one settled relationship
kind: milestone
state: done
created: 2026-11-29
project: CS-1648
outcome: How cesium-runtime and Cesium Native fit together, and how Cesium for Unreal, Unity and Omniverse consume cesium-runtime, is designed and decided.
done_when:
  - "c1: A design note in docs/design/ maps Cesium Native's libraries against cesium-runtime's crates, and lays out the options for how they relate, with a recommendation. Each fact about Cesium Native and the integrations cites a public source with the date it was read, and says \"can't tell\" where the sources don't."
  - "c2: The owner has decided how cesium-runtime and Cesium Native relate (cesium-runtime replaces Cesium Native, Cesium Native becomes a thin shell over it, they sit side by side, or another option the note turns up), on a decision item that carries the note's options and recommendation."
  - "c3: The owner has decided, for each of Cesium for Unreal, Unity and Omniverse, how it consumes cesium-runtime (through Cesium Native or directly over the C interface) and what reaches its shader system, and where our own native viewer sits."
  - "c4: The owner has decided how the two build and release together: Rust inside CMake builds, how the C interface is generated and versioned, versions across repositories, and where Cesium Native in WebAssembly (CS-806) fits."
  - "c5: The work those decisions call for is filed as items under the projects that will do it, each needing the decision it follows from."
constraints: [CS-1457 c1, CS-1777 c2, CS-1778 c3, CS-1779 c4]
check: "study the design note and its answered decision items, with a fresh reviewer checking each cited fact against its source"
check_results: ["answered 2026-12-05 owner: (recorded by the chief of staff from the owner's decision items) c1 the note (docs/design/cesium-runtime-and-cesium-native.md), fact-checked against its sources by a fresh reviewer on 2026-12-04 (corrections in 597ea142a9); c2 to c4 answered by the owner (CS-1777, CS-1778, CS-1779); c5 follow-on work filed and needing them (CS-1781, CS-1782, CS-1783), with Native's and the plugins' changes a parallel project outside this tracker"]
---

## Done when

Shaped with the owner on 2026-12-04. The clauses, the check and CS-1457's clause are in the front matter. The decision items for c2 to c4 come from CS-1457, and join the constraints when they're filed.

The owner settles it alone. Asked whether the milestone also waits for the Cesium Native and integration teams to agree, the owner answered (2026-12-04): "my decisions, i am the PM for all of those teams, too". So what those teams would have to change comes to the owner as a decision, not to the follow-ups for other teams (CS-19).

## Check

The owner reads the design note and the answered decision items. A fresh reviewer, who didn't write the note, checks each cited fact about Cesium Native and the integrations against its source and its date, and checks that every option in c2 to c4 has an answered decision item. For c5, `npx hitld work query` lists the filed items, each with a `needs` on its decision.

## Notes

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1". The owner put it in alpha.1.

CS-1457 joined, and moved from CS-1456 (native viewers) to this project. The native viewers build on its answer.

## Note (2026-12-04, decisions)

CS-1457's note is fact-checked. Its decisions are filed: CS-1777 for c2 (answered on 2026-12-04: a thin Native shell over the runtime, or the runtime replacing Native in the plugins), CS-1778 for c3 and CS-1779 for c4.

## Note (2026-12-04, answered)

The owner answered all three decisions: CS-1777 (B, a thin Native shell, or the runtime replacing Native in the plugins; the runtime's starting scope is styling, tile decoding, tile selection, client-side transcoding, and shared pieces such as math), CS-1778 (plugins through a thin Native, direct use explored; no shaders through the runtime, output as glTF and vectors; our native viewer is 2.0 on a native WebGPU) and CS-1779 (a C interface with a cbindgen header, separate versions with exact pins, its own repository before outside use). CS-806 is dropped.

Scope, from CS-1778's answer: this project concerns itself only with 2.0 and cesium-runtime. Native's changes and how the plugins use the runtime are a parallel project, so the note's Native build spike, styling in Native, the plugins' direct-use spike and the integration teams' material layers aren't filed here. The HLSL spike is dropped by CS-1778's part 2.

c5's follow-ups for this project are filed as proposals: CS-1781 (the native C interface), CS-1782 (2.0 on a native WebGPU) and CS-1783 (what else the runtime shares, math first).
