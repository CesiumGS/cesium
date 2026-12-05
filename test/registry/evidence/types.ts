// A claim of the evidence suite (CS-597): one stated accuracy or
// correctness property, the bound it states, and the test that checks it.
// The evidence report (scripts/evidenceReport.mjs) joins each claim with
// what its test measured in one run. test/evidence/README.md says how to
// add one.

/**
 * How the bound is known:
 * - `sampled`: fitted on one sample (at least one and a half times the
 *   largest error there) and checked on another, disjoint one (`sample`).
 *   Evidence at those inputs, not a proof for every input.
 * - `derived`: argued from the arithmetic (each operation's rounding), and
 *   checked by the test. The argument is in `basisNote`.
 * - `proved`: proved by a tool (Gappa, FPTaylor, Z3, Kani) whose run the
 *   test replays or checks. None yet.
 * - `exact`: a property with no tolerance, checked at the inputs its
 *   statement names.
 */
export type Basis = "sampled" | "derived" | "proved" | "exact";

/**
 * A sampled claim's two samples, which share no input: the bound is set
 * from `fit`, and the claim's test checks it on `check`, so the check isn't
 * the data the bound was set from.
 */
export interface ClaimSample {
  /** What the bound was fitted on: `seed 597`, or a part of a record. */
  readonly fit: string;
  /** What the claim's test checks the bound on. */
  readonly check: string;
  /** How many cases the check measures; its test asserts the number. */
  readonly cases: number;
}

export interface Claim {
  /** Unique, dotted: area, function, quantity (`geodetic.toCartesian.position`). */
  readonly id: string;
  /** What is claimed about: the function, implementation and source file. */
  readonly subject: string;
  /**
   * The claim in one or two plain sentences, with units. A sampled claim's
   * says where it was checked: "at the sampled inputs (seed 5970, 1,110
   * cases)", so nothing that quotes it reads it as holding everywhere.
   */
  readonly statement: string;
  /** The bound, in `unit`. 0 for an exact property. */
  readonly bound: number;
  /** What one unit of the bound is, with its physical size where it has one. */
  readonly unit: string;
  /** The inputs it is claimed over. */
  readonly domain: string;
  /** What the measured value is compared against. */
  readonly reference: string;
  readonly basis: Basis;
  /** A sampled claim's fit and check samples; set exactly when the basis is sampled. */
  readonly sample?: ClaimSample;
  /** Why the bound is what it is: the fit's largest and the margin, or the argument. */
  readonly basisNote: string;
  /** What the claim does not say. */
  readonly limits: string;
  /** The test file that measures it, from the repository's root. */
  readonly test: string;
  /** The work item that added or last changed the claim. */
  readonly item: string;
}
