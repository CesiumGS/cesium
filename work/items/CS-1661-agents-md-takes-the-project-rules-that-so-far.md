---
id: CS-1661
title: AGENTS.md takes the project rules that so far live only in the chief of staff's notes
kind: work
state: planned
created: 2026-11-29
project: CS-18
touches: [AGENTS.md]
---

## Done when

AGENTS.md (outside the hitld markers) states each rule below in the section it fits, in the file's own plain style, with the owner's date:

- **Design briefs have a scope fence** (owner, 2026-11-29). Every design brief has a "Not decided here" list naming what it doesn't decide and which item owns each part. Reviews flag content past that fence as "out of scope, belongs to CS-n", never as an Important to complete; those findings go to the owning item as inputs.
- **Reviews fix small findings, and a third round stops** (owner, 2026-11-29). The reviewer fixes a small Important finding (a few lines, no design change) in its own review pass and re-runs the affected tests; only a larger finding goes back as a fix round. An item that would need a third round stops: someone looks for the structural fix instead of another patch, and the bar for findings is never lowered.
- **Spikes are decision tools.** A spike states its data, settings and costs, compares the options A/B, and names the decisions it informs; it is not just a page of controls.
- **No time estimates.** Plans and items are ordered by milestones and dependencies, never by durations, and scope isn't cut on a guess at time.
- **Precision is not accuracy.** Writing keeps them apart, and two computations agreeing shows neither (add to Wording).
- **Pure refactors batch their tests.** A pure move type-checks per commit and runs the full suite and gates once at the end, bisecting on failure (add to Testing cadence).
- **No host compatibility yet.** Before alpha.1, "hosts rely on it" is no reason on its own to keep a shape; questions are framed by the architecturally right answer.
- **Open CASCADE never ships** (owner, 2026-11-30, CS-310). No package, build, bundle or handbook page contains it; `npm run setup` fetches it into the setup store, and only examples load it from there, as with a sky pack.
- **Measurements and visual checks run in Dyno** and land in its results store; scripts are for quick probes only (check the existing Dyno lines and add only what is missing).

Also:

- Nothing confidential goes in: no product, customer or partner names, no prototypes, and nothing about why the engine is designed for embedding.
- Rules already in AGENTS.md (the handbook updating with features, UI quality, build before mockup, "overall plan", hermetic tests) aren't repeated.
- CS-1582 writes the merge process (trains, replays, merge on green and its holds); this item doesn't.
- Docs only, through the docs lane: lint and `npx hitld work check` pass, and an empty changeset.

## Notes

The owner, 2026-11-29, asked whether rules kept in the chief of staff's notes belong in AGENTS.md instead, and answered "yes, move stuff into AGENTS.md". The chief of staff keeps its own working habits and the confidential context in its notes.

Not decided here: the merge process (CS-1582), or the orchestrator's settings (its cap, Dyno pauses and slot budget), which live in its scripts.
