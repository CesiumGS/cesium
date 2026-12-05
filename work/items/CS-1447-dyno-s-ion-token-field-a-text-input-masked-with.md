---
id: CS-1447
title: "Dyno's ion token field: a text input masked with CSS, not type=password"
kind: work
state: done
created: 2026-11-25
project: CS-199
needs: [CS-359]
claimed_by: orch-11-CS-1447
---

> **Proposal.** Source: CS-359's scoped check (`review-CS-359-2.md` in the orchestrator's folder), under the owner's "All three (Recommended)" (2026-11-26), relayed by orch-11. Why now: Dyno's ion token settings field (`bench/suite/views/IonTokenSettings.tsx`) is `type="password"`, so Chrome can treat it as a sign-in and offer to save the token in the device's password store. That conflicts with the rule that a session-only paste never goes to disk. Related: CS-1429, a keystore in Dyno. Size: small. Decider: owner. Filed 2026-11-26.

## Done when

- The field is a text input masked with CSS (`-webkit-text-security`, or a masked display), as CS-359's ShareKeyField is, with `autoComplete` off, `spellCheck` false and `autoCapitalize` off. Its Remember-on save to Dyno's own secrets file is unchanged.
- A markup test pins that the field has no password type.
- A person confirms by hand in Chrome that no save prompt appears after Use or after Remember.

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging proposals: "Commit all five (Recommended)".
