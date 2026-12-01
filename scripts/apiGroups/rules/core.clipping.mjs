export default {
  rules: [
    {"entry":".","from":"core/src/scene/world/clips.ts","group":"core.clipping"},
  ],
  overrides: {
    ClipFilter: "core.clipping",
  },
};
