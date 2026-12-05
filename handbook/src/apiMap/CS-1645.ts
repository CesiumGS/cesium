import type { ApiRow } from "../apiMap.ts";

// After a lost GPU device the engine makes its render context again on the
// replacement, and the stages the loss turned off stay off until the host
// turns them on (CS-1645).
export default [
  {
    group: "events",
    next: ["SuspendedStage"],
    nextLabel: "Engine.suspended, and `enabled` on custom shaders and styles",
    supporting: ["Engine", "CustomShader", "FeatureStyle"],
    status: "new",
    note: "After a lost GPU device, the stages the loss turned off stay off on the replacement device until the host sets their `enabled` back to true.",
    source: "docs/design/wgsl-input.md, section 4.5",
  },
  {
    group: "events",
    next: ["SuspendedStage"],
    nextLabel: "`Engine.onContextRestored`, experimental",
    supporting: ["Engine"],
    status: "new",
    note: "Called once the replacement GPU device's render context is made after a loss, with `Engine.suspended` as its detail, so a host knows when to make its worlds again. Experimental until what draws after a lost device is settled (CS-1937).",
    source: "docs/design/wgsl-input.md, section 4.5",
  },
] satisfies readonly ApiRow[];
