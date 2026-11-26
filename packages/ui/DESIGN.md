# The inspector: design

How the inspector overlay (`src/inspector.ts`) reads and behaves, section by
section, as sections are added. Its origin and the split between the engine,
the overlay and Dyno are in
[the analysis and experience design](../../docs/design/benchmark-analysis-and-experience.md),
"Inspector". The rules every section follows are at the top of
`src/inspector.ts`: values change, the layout doesn't; every slot is always
there; prose sits behind an "i"; state is in `data-*` attributes;
`test/inspectorStable.test.ts` holds the skeleton.

## Profile

### The story

You built a look: shadows, translucency, glare, haze. You open the inspector
on a machine and want to know whether this device draws that look, and where
it doesn't, what it draws instead and why. The Profile section answers that
in one place: what the engine read from the device, which implementation
paths it chose from those facts, and, for each feature of the look, what was
asked, what was given and the rule that decided it. Nothing about the look is
silent: a step taken for cost is a note in Problems, a pinned step that
can't run is a warning, and both point at a rule with its reason and
provenance.

Emulation makes the weak device visible on a strong one.
`Engine.create({ emulate: "intel-uhd-4k" })` (Dyno: `?persona=intel-uhd-4k`)
clamps the real device toward a persona, and the inspector says so in its
header, first, before any number. It is never kept by the engine or by
Dyno: a reload without the option runs the device as it is.

### Audience

An app developer checking their look on hardware they don't own, and an
engine developer checking that a rule fired where it should. Both read code
names (`ambientOcclusion`, `glare.intel.start`) and both want the reason in
words. A reader new to the profile model finds it behind the section's "i"
and each column's "i"; the plan is
[docs/superpowers/plans/2026-11-13-engine-profiles.md](../../docs/superpowers/plans/2026-11-13-engine-profiles.md).

### Layout

The section follows GPU and is closed by default, like GPU and Memory: it is
reference, and its numbers change only when the device, the look or the
view's size and altitude band do. The panel is 360 px wide, so nothing in it
is wider than one row of short cells.

1. **Header rows** (key and value): renderer and thread, fidelity, and
   Emulating, always present: "no", or the persona's name in the warning
   color. The view's name follows when the view has one.
2. **Facts:** the adapter (marked "(persona)" when emulating, since cost
   rules read the persona's), then a fixed set of rows per renderer: for
   WebGPU, fallback adapter, limits tier, the storage-write probe and the
   canvas format; for WebGL 2, the backend, software rendering and the
   performance-caveat answer. Below them, every optional feature the engine
   asks for has a slot in a grid of two columns (one on a narrow panel): ✓ and plain text where the
   device has it, – and muted text where it doesn't. Twelve slots on
   WebGPU, nine extensions on WebGL 2, whatever the device.
3. **Paths:** one row a path, its choice beside it and the reason behind an
   "i". The names are diagnostic.
4. **Features:** one table, grouped by importance (Essential, Preferred,
   Extra: every group's heading is there, an empty one dimmed), one row a
   feature of the catalog, with four columns:
   - **Feature**, in words; the option name and scope are in the row's title.
   - **Asked:** "on" (the engine picks the step), "off", or the pinned step.
   - **Given:** the step this device runs. A ↓ and the warning color mark
     one lower than asked; that row has a notice in Problems. A feature
     given "off" is muted.
   - **Why:** the rule that decided it, without the feature's prefix
     (`intel.start` in the Glare row), ≈ when its provenance says it is
     estimated rather than measured, and an "i" holding the whole trail:
     each rule, applied or only matched, with its reason and provenance.
     Where no rule decided, the cell holds a muted "—" and the trail says
     "No rule matched": unknown hardware gets the best supported step, and
     says so. (The words in the cell cut every other column at 380 px.)

   On a panel narrower than 300 px (Dyno's page at 380 px), Asked folds
   away: the ↓ in Given and each row's trail still say what was asked.

   The plan's sketch had importance as a column. At 360 px a fifth column
   cut every rule id to a few letters, so importance became the table's
   groups: the same information, read once per group instead of per row.

**Problems.** Support notices join the engine's errors there. The ones that
warn in the console (an unmet pin, a hard limit, an unsupported feature that
matters) are warnings and count in the header's status. The ones that are
only recorded (a step or a drop for cost) are notes, marked ↓, and don't
count: they are the engine doing its job.

**Header.** "emulating `<persona>`" is a chip before the summary's cells,
in the warning color, so the narrowest panel still shows it: a long
engine name is cut at 45% of the header, with an ellipsis and its whole in
its title. Without emulation the chip's
cell is there and empty.

### Checks

Both page themes (the panel keeps its own dark palette over either), 1440 px
and 380 px wide, keyboard only (every "i" is a button; the trail shows on
focus), reduced motion (nothing in the section moves), and a clean console.
