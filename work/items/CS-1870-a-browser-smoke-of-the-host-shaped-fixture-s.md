---
id: CS-1870
title: A browser smoke of the host-shaped fixture's page, under the gpu lock, in CI and before a release
kind: work
state: planned
created: 2026-12-05
project: CS-199
needs: [CS-1471]
---

> **Source:** CS-1471's report (2026-12-05), relayed by orch-11.

## Done when

- The fixture's built page (`test/hostFixture/page.js`) opens in a browser under the gpu lock and draws, in CI and before a release, failing with the bundler and step that broke.
