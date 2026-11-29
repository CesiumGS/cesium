import type { MoveFragment } from "../types.ts";

export default {
  list: "DEMOTE",
  move: {
    id: "D6",
    title: "`View.body`",
    today:
      "A public read-only field, set from `ViewOptions.body` (the Earth by default): the body whose sky and light the view sees. The renderer reads it (the environment, the view blocks, glare, shadows); no example, bench page or widget does.",
    move: "Keep `ViewOptions.body` and the field, documented as the view's sky and light body: a host showing a view from the Moon reads which body it shows. Section 10.3 left it to the review as a convenience; nothing argues for hiding it.",
    breaks: "Nothing either way: no example, bench page or widget reads it.",
    evidence: [
      { file: "packages/core/src/scene/View.ts", text: "readonly body: Body;" },
      {
        file: "packages/core/src/render/view/environment.ts",
        text: "view.body.atmosphere",
      },
    ],
    surface: [{ entry: "@cesium/core", name: "View", exported: true }],
    users: { pattern: /\bviews?\??\.body\b/, files: [] },
  },
} satisfies MoveFragment;
