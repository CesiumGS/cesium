// The transform graph and clipping live in files of their own, ahead of the
// directories they sit in.
export default {
  rules: [
    {"entry":".","from":"core/src/scene/world/worldCurvilinearMaps.ts","group":"core.transform"},
    {"entry":".","from":"core/src/camera/route.ts","group":"core.transform"},
    {"entry":".","from":"core/src/transform/","group":"core.transform"},
  ],
};
