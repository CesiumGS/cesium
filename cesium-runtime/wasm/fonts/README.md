# The tests' font

`NotoSans-Latin-Regular.ttf` is Noto Sans, Regular, from the Noto Project (version 2.015 of the font). Its license is the SIL Open Font License, Version 1.1, in `OFL.txt`; the font declares no reserved font name.

It is the text jobs' test font, and nothing more: no job reads it by itself (a job takes its font as bytes from the caller), and it is in neither `@cesium/runtime-wasm`'s `files` nor `@cesium/core`'s build. Whether a default font ships, and whether this binary, downloaded from Google Fonts and cut down here, may stay committed as an exception to the rule against committing downloaded data, are the owner's calls (CS-1648, and CS-1326's questions).

It is a modified version, as the license allows: the variable font `NotoSans[wdth,wght].ttf` from the Google Fonts repository (`ofl/notosans`), set to weight 400 and width 100, then cut to the Basic Latin, Latin-1 Supplement and Latin Extended-A blocks, general punctuation, the euro sign, the minus sign and the bullet, with kerning, ligatures, mark positioning and contextual forms kept, and hinting dropped (about 29 KB, 380 glyphs). The recipe, with `fontTools` 4.60:

```text
instancer: wght=400, wdth=100
pyftsubset --unicodes="U+0020-007E,U+00A0-00FF,U+0100-017F,U+2010-2027,U+2030,U+2032,U+2033,U+20AC,U+2212,U+2022"
           --layout-features='kern,liga,ccmp,locl,mark,mkmk,calt' --no-hinting --desubroutinize
```

What is pinned, and what isn't (checked 2026-12-05):

- The output: SHA-256 `1e07a320dd810cb18450168901d38ddc56e2876bad22da7ba30aad9759f4749d`, 28,900 bytes.
- The source: not pinned. The Google Fonts repository's commit and the input file's checksum weren't recorded when it was made, and the input isn't on this machine, so the recipe can't be rerun offline to record them.
- The license fields: `pyftsubset`'s default dropped the name table's license description and URL (name IDs 13 and 14); the copyright (ID 0) stayed. `OFL.txt` beside it carries the license, but the file alone doesn't. Before it ever ships, it is remade from a pinned source with `--name-IDs='*'` (a follow-up: it needs the source downloaded).
