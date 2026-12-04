---
id: CS-1739
title: "Every checkout gets LF line endings: .gitattributes pins * text=auto eol=lf"
kind: work
state: done
created: 2026-12-02
project: CS-609
claimed_by: orch-11-CS-1739
---

## Done when

- `.gitattributes` says `* text=auto eol=lf`, keeping its existing lines that still matter. Binary files stay binary.
- `git add --renormalize .` shows no content change on macOS, and the item says so. If any file was committed with CRLF, it's renormalized in the same change, and the item lists it.
- A Windows checkout gets LF: checked by reading git's attributes (`git check-attr eol`) in a test, and by the owner's next Windows pull.
- CS-1705's CRLF-tolerant readers stay as a second line.

## Notes

The owner, 2026-12-02: "Yes, pin LF" (the decision filed beside this item).

## Result

- `.gitattributes` says `* text=auto eol=lf`, keeps its `package.json` line, and marks the binary formats git could guess wrong (`b3dm`, `bin`, `cmpt`, `geom`, `glb`, `gif`, `i3dm`, `ico`, `jpg`, `kmz`, `ktx2`, `pdf`, `png`, `pnts`, `ttf`, `wasm`, `webp`, `woff`, `woff2`) as `binary`.
- `git add --renormalize .` on macOS changed no content: `git status` listed only `.gitattributes`. `git ls-files --eol` shows every text file already `i/lf`, so no file was committed with CRLF and none needed renormalizing.
- `test/gitattributes.test.ts` copies the repository's `.gitattributes` into a temporary repository and reads `git check-attr`: `eol` is `lf` for text paths, and `text` and `diff` are unset for binary paths. It never reads the live index. `test/registry/affected/inputs/CS-1739.ts` lists the file it reads.
- CS-1705's CRLF-tolerant readers are untouched, as a second line.
- The owner's next Windows pull is the last check of the done-when; a Windows checkout isn't tested here.
