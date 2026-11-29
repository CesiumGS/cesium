import type { MoveFragment } from "../types.ts";

export default {
  list: "PROMOTE",
  move: {
    id: "P2",
    title: "`branchPath` and the tree model",
    today:
      "A `Frame` knows its parent and nothing else: no entry point lists a reference frame's children or finds two reference frames' common ancestor. The frames explorer builds its own tree (`TreeNode`, `buildTree`, `pathToRoot`, `branchPath`) to draw the tree diagram and to say which edges a route crosses. The tree diagram is the widget section 16 says the review promotes.",
    move: "Add the tree to `@cesium/frames`: a reference frame's children (or a `Frames.tree()` snapshot), and `branchPath(a, b)` returning the up and down legs through the common ancestor. Move the tree diagram (`panel/TreeDiagram.tsx`) to `@cesium/ui` once it takes that model.",
    breaks:
      "Nothing breaks: an addition. The frames explorer's `tree.ts` keeps only its own fields (edge notes, scenario flags).",
    evidence: [
      {
        file: "examples/frames-explorer/tree.ts",
        text: "export function branchPath(",
      },
      {
        file: "examples/frames-explorer/tree.ts",
        text: "export function pathToRoot(tree: TreeNode, id: string): TreeNode[] {",
      },
      {
        file: "packages/frames/src/Frame.ts",
        text: "readonly parent: Frame | undefined;",
      },
      {
        file: "examples/frames-explorer/panel/TreeDiagram.tsx",
        text: "export function diagramLayout(",
      },
    ],
    surface: [{ entry: "@cesium/frames", name: "branchPath", exported: false }],
  },
} satisfies MoveFragment;
