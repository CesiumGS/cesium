---
id: CS-857
title: "Subdivision surfaces have a measured path: OpenSubdiv in WebAssembly or a TypeScript patch conversion"
kind: milestone
state: done
created: 2026-11-21
project: CS-193
outcome: A measured comparison settles how 2.0 draws subdivision surfaces, by size, start time and fidelity, so the B-rep and mesh work builds on one path.
done_when:
  - "c1: Both routes for subdivision surfaces are measured on the same models (conversion time, patch counts, memory, draw cost, download size), and the owner has chosen the path 2.0 takes."
constraints: [CS-577 c1, CS-1242 c1]
check: "study the spike's measurements and the owner's answer to CS-1242"
check_results: ["answered 2026-12-05 owner: (recorded by the chief of staff from the owner's decision items) CS-577 measured both routes on the same cages (spikes/subdivision/README.md, Dyno run 2026-11-24T12-15-15-415Z-apple-metal-3); the owner chose B on CS-1242 (OpenSubdiv in WebAssembly only, lazily loaded)"]
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's review of the Health view's exceptions, 2026-11-21: CS-577 belongs with the B-rep work, in alpha.1.

On 2026-11-24, CS-1242 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.
