# Mesh editing

A plain polygon mesh, edited directly: pick a vertex, an edge or a face and drag it. It sits beside the CSG sample (`examples/csg/`), which edits B-reps through a modeling kernel. Here the page owns the mesh outright, and the engine only draws it. That makes it the simplest honest test of the question in CS-453 ("What editing should the engine support?") for the CAD-style mesh half: how often an edited mesh's buffers change, and what the engine's seams make easy or hard.

## Audience and story

Two readers at once:

- **Graphics engineers** who will build an editor on the engine. They want to see what one drag costs the engine, measured, and which way of feeding it edits is cheaper.
- **Subject-matter experts** (CAD and BIM users) who want to know the tool is trustworthy. They want the selection to be unambiguous, the numbers to be in meters, and undo to always work.

The story is one sentence: **the application owns the mesh, and the engine is told about each change.** Every drag is a few vertex moves in the page's own double-precision arrays; the engine sees new geometry, at most once a tick, and the page counts what that costs.

## What is on the page

- **The mesh.** One of three modest quad meshes: a box with each side cut 4 × 4 (96 faces), a plate of 16 × 16 quads 0.75 m off the ground (256 faces) and a cylinder of 24 sides, cut twice up its side, with a 24-sided cap at each end (50 faces). Each is a list of vertices in meters (east, north and up at a site) and a list of polygon faces. Faces are drawn flat, as triangle fans, and each is a feature, so the engine's pick names it.
- **Three modes**, as in any mesh editor: Vertex, Edge and Face. The mode decides what the pointer hovers, what a click selects and what a drag moves. Keys 1, 2 and 3 switch them.
- **Highlights.** What is under the pointer is blue, what is selected is orange. Vertices show as small cubes (in Vertex mode, all of them; in the other modes, only the selection's). An edge is a thin bar along it. A face is a tinted copy laid just over it. The wireframe is always drawn.
- **Dragging.** A drag moves the element in the plane facing the camera through the point grabbed. With Shift held, it moves along the element's normal instead (a face's normal, or the mean of the faces' normals around a vertex or edge). Along the normal, a drag holds still while the pointer's ray runs within about 11° of the normal (a face seen nearly end-on, where a pixel would be meters) and the status line says why, and no drag goes further than three times the mesh's size. Escape cancels a drag and puts the element back. The status line over the bottom of the view says the axis and the distance as it goes; a screen reader hears the drag's start and end only.
- **Undo and redo** for every drag and every nudge, with buttons and the usual keys (Ctrl or ⌘ with Z, and Shift for redo). Reset puts the mesh back as it was made.
- **The keyboard alone** does everything the pointer does: Previous and Next select elements of the mode in order, and the nudge buttons move the selection 0.1 m east, west, north, south, up or down. The same keys work with the view focused: `[` and `]`, the arrow keys, and Page Up and Page Down.
- **How the engine is fed: an A/B.** Two ways, switched in the panel:
  - **Split** (the default): when a drag starts, the faces and edges that touch a moving vertex move into small draws of their own, the rest stay in a static draw made once, and each tick rebuilds only the small one. This is the "transient tier" of `docs/design/editing.md` ("Buffers change at three rates"), built from the public API.
  - **Whole mesh**: each tick replaces the mesh's draws outright.
- **What the last drag cost**, measured, never estimated:
  - ticks the drag drew in, and geometry replaced per tick: the bytes the page handed to `World.addMesh` (positions, normals, feature IDs and indices) and how many meshes;
  - the engine's own count of the CPU-side GPU work in those ticks (`Engine.trackGpuWork`, `FrameStats.work`): buffer writes and copies with their bytes, and buffers created;
  - the engine's main-thread render time per tick (`FrameStats.lastCpuMs`) and its GPU time (`Engine.gpuSample`), as medians, or "can't tell" where the browser gives no GPU timestamps;
  - the page's own rebuild time per tick (the page's code, timed with `performance.now`), apart from the engine's.

  The engine's counts are for the whole tick, the sample's draws and everything else; the page's bytes are the sample's alone. So beside each of the drag's medians the table gives the same median for the latest rendered ticks in which the page gave the engine no geometry (orbiting the view, a marker's tint): what a tick costs anyway.

- **The engine's pick**, beside the page's: a click asks the engine (`Viewer.pick`) what is under the pointer too, and the selection's card says what it named and whether that is the same element. Faces are features, and so are the vertex markers (one feature per instance); edges are not.
- **What it found**: four short lines in the panel, and the longer note below (for CS-453).

## How it is built

- `mesh.ts`: the mesh as plain data (`EditMesh`), its three makers, its edges and which faces meet at each, normals, and the vertices an element moves.
- `buffers.ts`: the mesh's faces and edges as `MeshData` for any subset of faces, and the split a drag uses (the live faces and edges, the static rest), with their byte counts.
- `hits.ts`: what is under a pixel, tested on the page's own mesh: a ray against the faces' triangles, then the nearest visible vertex or edge within a few pixels. A vertex or an edge is visible when nothing on the ray to it is nearer.
- `drag.ts`: a drag in the camera's plane or along a normal, from the CSG sample's view math (`../csg/viewMath.ts`).
- `history.ts`: undo and redo, each step the vertices it moved with their positions before and after.
- `cost.ts`: the drag's measurements, gathered per tick in `Engine.onAfterTick`, and how they're summarized.
- `main.ts`: the scene, the draws, the pointer and keys, and the panel. `styles.ts`: the panel's look, from the gallery's StrataKit tokens.

The page reaches for nothing private. Everything it uses is in `@cesium/next`'s entry points and the viewer's: `World.addMesh`, `addDraw`, `removeDraw`, `removeMesh`, `addMaterial`, `setInstance`, `Engine.onTick`, `onAfterTick`, `wake`, `trackGpuWork`, `stats` and `gpuSample`, and `Viewer.pick`, `zoomTo` and `setSun`. Its view math is the CSG sample's (`examples/csg/viewMath.ts`), built on the camera's public fields. What it had to work around is in the findings.

## Layout

The side layout: the view on the left, the panel on the right, stacked under the view at 900 px and narrower. The panel reads top to bottom in the order a person needs it:

1. **Mode**: the segmented Vertex, Edge and Face control, with one line under it saying what a drag does and how to change the axis.
2. **Selection**: what is selected, its position in meters, the engine's pick, and the keyboard's tools (Previous, Next, and the nudge buttons).
3. **Edit**: Undo, Redo and Reset, and the mesh.
4. **Feeding the engine**: the A/B, and the last drag's cost as a table with two columns, the drag's and the ticks without an edit.
5. **What it found**: four lines.

The status line over the view's bottom says what the pointer is over, or the drag's axis and distance. Nothing else is laid over the view, so the gallery's inspector keeps its corner.

## Findings for CS-453

What the sample found about editing a mesh in the engine, at its mesh sizes (up to 256 faces and 289 vertices), checked in headless Edge on the executor's own server on 2026-11-23. There is no Dyno run behind these figures (see the last point below): the bytes and counts come from the page's own cost table, read by a Playwright driver on that date after orbiting the view to fill the column of ticks without an edit, then a 30-step drag (about 50 px) of one vertex in Vertex mode, first with the split feed, then again with the whole mesh, at the gallery's default size (1500 × 950 px window). The box figures are from dragging a vertex in the middle of a side of the box, where four faces meet; the plate's, from its corner vertex. Bytes and counts are the page's and the engine's own; times stay out of this note, since they are the machine's.

**What worked through the seams.**

- **Geometry submission takes an edited mesh as new geometry.** In a tick listener (`Engine.onTick`), `removeDraw` and `removeMesh` of the old mesh, then `addMesh` and `addDraw` of the new one, so no tick draws without it. On the engine's own shaders nothing waits for a pipeline, unlike the CSG sample's custom shader (`examples/csg/swap.ts`).
- **The transient tier can be built today from the public API.** Splitting the faces a drag touches into draws of their own cuts what each tick hands the engine to those faces: dragging a vertex on a side of the box, 672 B a tick against 18.8 KiB for the whole mesh; a corner of the plate, 200 B against 51.0 KiB. The split costs its own geometry once, at the start and the end of the drag (37.5 KiB in six meshes for the box).
- **Instances are the one partial update the API has.** The vertex markers are one instanced draw, and a drag moves its markers with `setInstance`, one call per moved vertex, with no new geometry.
- **Per-draw constants carry the highlights' colors** (`addDraw`'s `color`, instance tints), so hovering a vertex or an edge never rewrites the mesh. A hovered or selected face is different: its highlight is a one-face mesh of its own, so each change of the hovered face is a new mesh and a new draw, and those aren't counted in the cost table unless they happen during a drag.
- **Picking names what is a feature.** With one feature per face, the engine's pick named the same face the page's ray found. With a feature ID per instance, a click on a vertex's marker named that vertex; a click a few pixels beside it named the face under it.

**What didn't, or was hard.**

- **No way to change a mesh's vertices in place.** `MeshHandle` is immutable: an edit is a new mesh and a new draw each time, with new arena ranges and a new draw record. A `World.updateMesh(handle, first, positions)` (or a writable stream) would let a drag write only the moved vertices' bytes. The split shrinks the cost; it doesn't remove it.
- **Every tick that uploads geometry creates a 1 MiB staging buffer.** The world's upload queue (`packages/core/src/render/world/uploads.ts`, `UPLOAD_CHUNK_BYTES`) makes a new mapped buffer of at least 1 MiB for the tick's uploads and destroys it after the copy. So a 200 B edit creates 1 MiB of buffer each tick of the drag: the engine counted 7 buffers (1.00 MiB) a tick while dragging, against 6 (80 B) in ticks without an edit. Some ticks of a face drag made two. A reused staging ring would remove it; that is the engine's, not the editor's.
- **Picks are a few ticks late and name features only.** Hover at the pointer's pace, and any edge, needs the application's own hit test on its own copy of the mesh, as the CSG sample's gizmo does. An editor keeps that copy anyway. For tiled content a vertex or an edge pick would need a feature per vertex or edge, which the feature-ID seam can carry only by drawing them as features (as the markers are).
- **No depth bias for triangles** (expected from the pipeline's code, not measured). A face highlight is a copy lifted just off the face along its normal; lines get the pipeline's pull toward the camera, triangles don't.
- **Fixed-size markers** (the billboard half expected from `DrawOptions.billboard`'s description, not tried). Vertex markers are cubes sized in meters, so they shrink with distance. A billboard keeps its pixel size but is depth-tested against the faces it sits on, so half of it hides; `depthTestDistance` puts it in front of everything, the back side's too.
- **The cost is counted for the whole tick.** `FrameStats.work` doesn't say which writes were the edit's; the page counts its own bytes beside it, and reads the engine's counts against ticks without an edit.
- **Dyno can't measure a drag yet.** Its example scenes settle and read a still view; a drag needs a scripted pointer. The sample reports the engine's own counters live instead; a Dyno scene for it is proposed as follow-up work.

**What it means for CS-453's CAD-style mesh half.** Edited meshes coexist with everything else as ordinary draws, and an editor can build its own transient tier. Two engine changes would make it cheap: a partial write into an existing mesh's streams, which streamed content never needs and an editor needs on every tick of a drag; and a staging ring for small uploads, which every edit tick pays for today. Those are the items to file if the owner wants mesh editing beyond samples.

## Known edges

- Topology never changes: there's no adding, deleting, extruding or merging. Moving is the whole of the editing, because buffer churn is the question.
- A drag can fold a face over itself or make a quad non-planar; faces are drawn as fans from their first vertex, so a non-planar quad shows a crease. The page doesn't stop it.
- The selection's engine pick is asked at the click's pixel; if the face is covered there by a marker or a highlight, the pick says what it saw.
