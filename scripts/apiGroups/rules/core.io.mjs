// The row types a source writes and a render feature reads (CS-848): in
// `scene/` so the renderer reaches them without reaching the content tier,
// and `source/types.ts` re-exports them. They belong with the sources
// (the `core/src/scene/rows.ts` rule).
export default {
  rules: [
    {"entry":".","from":"core/src/io/","group":"core.io"},
    {"entry":".","from":"core/src/source/","group":"core.io"},
    {"entry":".","from":"core/src/scene/rows.ts","group":"core.io"},
  ],
};
