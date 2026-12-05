// The pick window's switch (docs/design/pick-query-service.md, step 4a;
// CS-1919): a development knob, internal and off by default, that routes
// every point and position pick through the pick window
// (render/view/pickDomain.ts) instead of the full-screen ID target. Dyno's
// measurement of the window against the target (CS-1922, CS-1923) sets it
// for one arm. Nothing in the public API reaches it.
//
// It is read once, when an engine's render context is made
// (`RenderContext.pickWindow`), since it changes the pipelines the context
// makes: set it before `Engine.create`. One per page, like
// `shadowCasterBias` (scene/shadowTuning.ts).
//
// With it on:
// - the opaque pass masks the writes to the `rg16uint` ID target
//   (`featureId.msaa`) in the engine's pipelines that write it, and stores
//   nothing in it (`storeOp: "discard"`);
// - no pick encodes the old `"pick"` compute pass or binds the ID target, the
//   pick-only tick of an idle view and the translucent terrain the CPU stood
//   in for included: the window draws them all (render/view/picks.ts);
// - the window draws the engine's draws that the opaque pass drew IDs for,
//   and the translucent ones too: triangles, lines, points, billboards,
//   stroke sets, splats and blended draws. Two kinds that wrote the ID
//   target have no window variant yet, and a pick sees through them,
//   answering what the window draws behind them: a view's section caps
//   (`View.clipCaps`), and the draws of a render feature that declares
//   `ids: "surfaces"` (render/features/feature.ts);
// - the window samples each pixel's center, where the old pass read the ID
//   target's sample 0, about 0.4 px from it: the two agree inside a shape
//   and may differ at its edges. A point or a stroke is hit at a pixel
//   where its coverage would have covered sample 0;
// - a post stage that reads IDs (`reads: ["ids"]`) is refused, with an error
//   naming the switch (render/view/viewFrame.ts), and a graph stage's pass
//   that reads `ChainIo.ids` is reported the same way, and reads zeros
//   (render/post/chain.ts).

/** The switch. Set `on` before `Engine.create`; development only. */
export const pickWindowSwitch: { on: boolean } = { on: false };

/** How errors name the switch. */
export const PICK_WINDOW_SWITCH_NAME = "pickWindowSwitch";
