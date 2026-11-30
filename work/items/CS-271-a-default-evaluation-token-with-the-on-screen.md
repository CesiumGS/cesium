---
id: CS-271
title: A default evaluation token, with the on-screen notice
kind: work
state: planned
created: 2026-11-13
project: CS-191
needs: [CS-269, CS-270, CS-1343, CS-1618]
---

## Done when

A fresh app evaluates 2.0 with no token of its own and sees the default-token notice; an expired token fails with a clear message; AGENTS.md's token rule is updated; `keepEnvSecretsOut` and `findSecrets` stay on, and the token stays out of the handbook.

Detail: `docs/design/ion-as-a-module.md`, "A default evaluation token".

## Notes

CS-1343 (ion issues 2.0 its own evaluation token) joined its needs on 2026-11-24, from the owner's answer to CS-270.

Needs CS-1618 in place of CS-150, which merged into it. From the owner's overlap pass (2026-11-30: "Resolve, show me after").
