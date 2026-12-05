// cesium-runtime's geodetic vector record (CS-1825), which the evidence
// suite measures the runtime's math crate by (CS-597). The parsing is
// pure; `readRecord` reads the file from the repository, so a test that
// imports this module reads it, and test/registry/affected/inputs/CS-597.ts
// lists that test.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Radii } from "./measure.ts";

/** The record, from the root. */
export const RECORD_PATH = "cesium-runtime/crates/math/vectors/geodetic.txt";

/** One line of the record. */
export interface RecordVector {
  readonly line: number;
  readonly name: string;
  readonly radii: Radii;
  readonly input: readonly [number, number, number];
  /** The runtime's outputs, or its refusal's word. */
  readonly outputs: readonly number[] | string;
}

const view = new DataView(new ArrayBuffer(8));
function fromHex(h: string): number {
  view.setBigUint64(0, BigInt(`0x${h}`));
  return view.getFloat64(0);
}

/** The record's vectors, parsed from its text. */
export function parseRecord(text: string): RecordVector[] {
  const out: RecordVector[] = [];
  text.split("\n").forEach((raw, i) => {
    if (raw === "" || raw.startsWith("#")) {
      return;
    }
    const [name, ...rest] = raw.split(" ");
    const outputs = rest.slice(6);
    const [r0, r1, r2, i0, i1, i2] = rest.slice(0, 6).map(fromHex);
    out.push({
      line: i + 1,
      name: name!,
      radii: [r0!, r1!, r2!],
      input: [i0!, i1!, i2!],
      outputs:
        outputs.length === 1 && !/^[0-9a-f]{16}$/.test(outputs[0]!)
          ? outputs[0]!
          : outputs.map(fromHex),
    });
  });
  return out;
}

/** A part of the record, by its lines. */
export interface RecordSample {
  /** How a claim names it. */
  readonly name: string;
  readonly keeps: (v: RecordVector) => boolean;
}

/**
 * The runtime's claims are fitted on the record's odd-numbered lines and
 * checked on its even-numbered ones. The halves are disjoint by line, not by
 * input (18 of 1,794 distinct inputs, by function, radii and input values,
 * with -0 equal to 0, repeat across halves). The record's inputs are the
 * runtime's own (CS-1825), so there is no seed to choose.
 */
export const RECORD_FIT: RecordSample = {
  name: "the record's odd-numbered lines",
  keeps: (v) => v.line % 2 === 1,
};

export const RECORD_CHECK: RecordSample = {
  name: "the record's even-numbered lines",
  keeps: (v) => v.line % 2 === 0,
};

/** The record, read from the repository. */
export function readRecord(): RecordVector[] {
  return parseRecord(
    readFileSync(resolve(import.meta.dirname, "..", "..", RECORD_PATH), "utf8"),
  );
}
