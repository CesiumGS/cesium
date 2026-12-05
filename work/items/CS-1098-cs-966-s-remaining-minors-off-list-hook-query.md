---
id: CS-1098
title: "CS-966's remaining minors: off-list hook query tokens through a proxy, a proxy's fixed secret header, two tests, and a behavior note"
kind: work
state: planned
created: 2026-11-23
project: CS-191
needs: [CS-966]
---

> **Proposal.** Source: CS-966's round-3 security review (2026-11-23). None fails open. Size: small. Decider: owner. Filed 2026-11-23.

## Done when

- A hook-added query token whose name isn't on the fixed list, riding a proxy's `X-Target-URL` under follow, is documented as the host's choice under CS-1034 A.
- A custom `RequestProxy`'s fixed secret header that follows a redirect when the target carries no token is documented the same way.
- Two tests are added: an off-list, mixed-case credential key, and a hook-moved target through a proxy.
- The behavior note is in the docs: ion and iTwin endpoints through a credential-forwarding proxy now refuse a gateway redirect in browsers, which fails closed.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
