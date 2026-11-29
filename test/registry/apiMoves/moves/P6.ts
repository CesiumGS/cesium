import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P6",
    title: "The stale-answer and generation patterns around async work",
    today:
      "Examples guard every async answer by hand: a generation counter compared when the answer lands (frames explorer's `scenarioHost.ts`, `orion.ts`, `lighthouseWindow.ts`; the design globe's `cursor.ts`; the transform graph's `main.ts`), a token handed out and checked (`cameraRig.ts`'s `frameIfStill`, `overlayControl.ts`, the CSG example's `swap.ts`), and an `AbortController` per request where the API takes a signal.",
    move: "Make the API do it: an `AbortSignal` on every call that starts async work (section 15.2's shape rule), and a superseding form where an app asks again before the last answer lands (a request that names what it replaces, or a `latest` handle that drops the stale answer). The review picks which.",
    breaks:
      "Nothing breaks if the signal is an optional option. The examples' counters go as each API takes one.",
    evidence: [
      {
        file: "examples/frames-explorer/scenarioHost.ts",
        text: "if (disposed || gen !== generation) {",
      },
      {
        file: "examples/frames-explorer/cameraRig.ts",
        text: "frameIfStill(token: number, zoom: () => void): void;",
      },
      { file: "examples/design-globe/cursor.ts", text: "generation++;" },
      { file: "examples/csg/swap.ts", text: "this.token++;" },
    ],
  },
} satisfies MoveFragment;
