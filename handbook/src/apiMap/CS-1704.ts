import type { ApiRow } from "../apiMap.ts";

// The Viewer's content warning says why (CS-1704): the role and the reason
// a host application can read from `ViewerWarning`.
export default [
  {
    group: "viewer",
    next: ["ui:ContentRole", "ui:ContentFailureReason"],
    supporting: [],
    status: "new",
    note: "A `\"contentFailed\"` warning names the piece that didn't load (`role`) and why (`reason`): the access token was refused, the asset isn't in the token's account, or the network couldn't reach it. Its message says what to do and never shows the address, an asset ID or the token. A host application can read the two fields to offer its own fallback.",
  },
] satisfies readonly ApiRow[];
