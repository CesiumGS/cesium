// The protocol table's rows, from the fragments in `names/` and `members/`
// (packages/core/src/thread/protocol.ts says what a row is).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  memberRows,
  protocolRows,
  type MemberFragment,
  type MemberRow,
  type NameFragment,
  type ProtocolRow,
} from "../../../packages/core/src/thread/protocol.ts";
import { loadFragments } from "../fragments.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

/** The table's rows, read from the registry's folder (this one, or a copy). */
export async function loadThreadProtocol(root = here): Promise<{
  readonly protocol: ProtocolRow[];
  readonly members: MemberRow[];
}> {
  const [names, members] = await Promise.all([
    loadFragments<NameFragment>(join(root, "names")),
    loadFragments<MemberFragment>(join(root, "members")),
  ]);
  return {
    protocol: protocolRows(names.map((f) => f.rows)),
    members: memberRows(members.map((f) => f.rows)),
  };
}
