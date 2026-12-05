// The evidence suite's claims, from the fragments in `claims/` (CS-597; one
// file per item, CS-1496). A branch that adds a claim adds a fragment named
// for its item and edits no shared list.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadFragments } from "../fragments.ts";
import type { Claim, ClaimSample } from "./types.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

/** Every claim, and the problems with the set: a repeated id, a bad row. */
export async function loadClaims(root = here): Promise<{
  readonly claims: ReadonlyMap<string, Claim>;
  readonly problems: readonly string[];
}> {
  const fragments = await loadFragments<readonly Claim[]>(join(root, "claims"));
  const claims = new Map<string, Claim>();
  const problems: string[] = [];
  for (const { file, rows } of fragments) {
    for (const claim of rows) {
      if (claims.has(claim.id)) {
        problems.push(`${claim.id} is in claims/${file} and another fragment`);
        continue;
      }
      if (!/^[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)+$/.test(claim.id)) {
        problems.push(`${claim.id} (claims/${file}) isn't a dotted id`);
      }
      if (
        !(claim.bound >= 0) ||
        (claim.basis === "exact") !== (claim.bound === 0)
      ) {
        problems.push(
          `${claim.id} (claims/${file}): its bound must be 0 when its basis is exact, and only then`,
        );
      }
      const sample = claim.sample;
      if ((claim.basis === "sampled") !== (sample !== undefined)) {
        problems.push(
          `${claim.id} (claims/${file}): it must name its fit and check samples when its basis is sampled, and only then`,
        );
      } else if (sample) {
        const qualifier = samplePhrase(sample);
        if (sample.fit === sample.check) {
          problems.push(
            `${claim.id} (claims/${file}): its bound is checked on the sample it was fitted on`,
          );
        }
        if (!claim.statement.includes(qualifier)) {
          problems.push(
            `${claim.id} (claims/${file}): its statement doesn't say "${qualifier}"`,
          );
        }
      }
      if (!/^test\/evidence\/[A-Za-z0-9]+\.test\.ts$/.test(claim.test)) {
        problems.push(
          `${claim.id} (claims/${file}): its test isn't a file in test/evidence`,
        );
      }
      claims.set(claim.id, claim);
    }
  }
  return { claims, problems };
}

/**
 * What a sampled claim's statement says about where it was checked:
 * `at the sampled inputs (seed 5970, 1,110 cases)`.
 */
export const samplePhrase = (sample: ClaimSample): string =>
  `at the sampled inputs (${sample.check}, ${String(sample.cases).replace(/\B(?=(\d{3})+$)/g, ",")} cases)`;

/** The claim with this id; throws if there is none, so a renamed claim fails its test. */
export function claimOf(claims: ReadonlyMap<string, Claim>, id: string): Claim {
  const claim = claims.get(id);
  if (!claim) {
    throw new Error(`No claim ${id} in test/registry/evidence/claims/`);
  }
  return claim;
}
