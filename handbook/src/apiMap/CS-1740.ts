import type { ApiRow } from "../apiMap.ts";

// A tileset added by reference that fails warns with the "tileset" role
// (CS-1740): one more member of `ContentRole`, which `ViewerWarning.role`
// carries. For the API review: the experimental role type now covers a
// piece an application added, not only the profile's four.
export default [
  {
    group: "viewer",
    next: ["ui:ContentRole"],
    supporting: [],
    status: "new",
    note: '`Viewer.addTileset` of a reference (an ion asset) that fails to resolve or load now also warns `"contentFailed"` with the role `"tileset"` and its own reason, once per failed tileset, and still rejects. A URL, and an aborted load, don\'t warn. Examples read the warning\'s text for their own notes instead of the error\'s.',
  },
] satisfies readonly ApiRow[];
