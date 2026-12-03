---
id: CS-1739
title: "Every checkout gets LF line endings: .gitattributes pins * text=auto eol=lf"
kind: work
state: planned
created: 2026-12-02
project: CS-609
---

## Done when

- `.gitattributes` says `* text=auto eol=lf`, keeping its existing lines that still matter. Binary files stay binary.
- `git add --renormalize .` shows no content change on macOS, and the item says so. If any file was committed with CRLF, it's renormalized in the same change, and the item lists it.
- A Windows checkout gets LF: checked by reading git's attributes (`git check-attr eol`) in a test, and by the owner's next Windows pull.
- CS-1705's CRLF-tolerant readers stay as a second line.

## Notes

The owner, 2026-12-02: "Yes, pin LF" (the decision filed beside this item).
