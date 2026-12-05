// The inlet table in docs/design/trust-boundary.md is generated from the
// annotations on the seams' schemas (CS-1049's rule 9, row 5: CS-1512), and
// this fails when it's stale. To write it again after a schema's outcome
// changes: `INLET_TABLE=write npx vitest run test/inletTable.test.ts`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INLET_TABLE_END,
  INLET_TABLE_START,
  inletTable,
  outcomesOf,
} from "../packages/core/src/boundary/schema.ts";
import { INLET_SEAMS } from "./inletSeams.ts";

const DOC = join(
  import.meta.dirname,
  "..",
  "docs",
  "design",
  "trust-boundary.md",
);

/** The document with `table` between its markers. */
function withTable(text: string, table: string): string {
  const start = text.indexOf(INLET_TABLE_START);
  const end = text.indexOf(INLET_TABLE_END);
  if (start < 0 || end < start) {
    throw new Error("trust-boundary.md has no inlet table's markers.");
  }
  return `${text.slice(0, start + INLET_TABLE_START.length)}\n\n${table}\n\n${text.slice(end)}`;
}

describe("the inlet table (CS-1512)", () => {
  it("in docs/design/trust-boundary.md is the one the annotations generate", () => {
    const text = readFileSync(DOC, "utf8");
    const generated = withTable(text, inletTable(INLET_SEAMS));
    if (process.env.INLET_TABLE === "write" && generated !== text) {
      writeFileSync(DOC, generated);
      return;
    }
    expect(text).toBe(generated);
  });

  it("lists every inlet's root and each tagged case, with no part of the table written by hand", () => {
    const table = inletTable(INLET_SEAMS);
    const rows = table.split("\n").filter((line) => line.startsWith("| `"));
    const required = INLET_SEAMS.flatMap((seam) =>
      seam.inlets.flatMap((spec) => outcomesOf(spec)),
    );
    expect(rows).toHaveLength(required.length);
    // Each tagged case of the content seam's push and op, and of a pass.
    for (const node of [
      "`change`, `kind: samples`",
      "`change.changes.ops[*]`, `op: delete`",
      "`image.pixels`, `format: encoded`",
      "`pass`, `slot: translucent`",
    ]) {
      expect(table).toContain(node);
    }
  });

  it("its generator follows a change to an annotation", () => {
    const [seam] = INLET_SEAMS;
    const spec = seam!.inlets[0]!;
    const changed = inletTable([
      {
        ...seam!,
        inlets: [
          { ...spec, outcome: { ...spec.outcome, apply: "a planted rule" } },
        ],
      },
    ]);
    expect(changed).toContain("a planted rule");
    expect(inletTable(INLET_SEAMS)).not.toContain("a planted rule");
  });
});
