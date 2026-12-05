---
id: CS-1067
title: Tools and binaries with no pin of their own
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): partly stale: pnpm-workspace.yaml's allowBuilds already blocks dependency build scripts, and scripts/slangTools.mjs already checks slangc against the release's published SHA-256, so the .npmrc part no longer fits a pnpm install. What remains is supply-chain policy (pins in the repository) and CS-609 has no milestone past alpha.1."
created: 2026-11-22
project: CS-609
---

> **Proposal.** Source: the Fable security review (`fable-review-security.md`, finding 6), 2026-11-22. Severity: Minor. Land before: beta.1; the Basis record with CS-811. Decider: owner.

## Done when

- pin slangc's SHA-256 per platform in the repository and fail without a match; record the Basis commit and the file hashes in NOTICE with a test that checks them; add `.npmrc` with `ignore-scripts=true` and run the few needed scripts by name.
- Also pin naga's version and record a hash of the shader module's WebAssembly (`docs/design/wgsl-input.md`, section 12.4).
- The finding's evidence in the review is rechecked first, since the code may have moved.
