---
id: CS-1363
title: What text does an integer feature key become?
kind: decision
state: done
created: 2026-11-25
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-25T16:03:02.709Z
answered_via: main-session
answered_by: owner
---

## Question

What text does an integer feature key become? Hosts write and save it, so it can't change later (a one-way door). Raised by CS-1338's design (keyed components across the content-source seam), relayed by orch-11 on 2026-11-25.

## Options and recommendation

- A. One form, decimal, as `BigInt(value).toString()` writes it: today's tileset rule.
- B. Decimal plus a second text form the content declares; sources that differ wouldn't join.
- C. Keys typed as string or bigint, which changes every key in change sets, StableKey and the edit layer.

Recommended: A, with two rules written into the key-text rule and tested both ways (value to text, text to value):

1. The value, not the bits: a 64-bit column's declared type (signed or unsigned) decides the text, so unsigned all-ones is `18446744073709551615` and signed is `-1`.
2. One spelling: ASCII digits, no leading zeros, no `+`, and `-` only before a negative number. A reader refuses any other spelling rather than normalizing it.

From first principles: a key is an identity, so each value has exactly one text and each text exactly one value, and joins between sources need no knowledge of each other's conventions. B gives one feature two keys. C solves a collision the design already prevents: each content declares one typed identity property in its own namespace.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`). The owner asked for the first-principles reasoning above, then answered "Yes, decimal".
