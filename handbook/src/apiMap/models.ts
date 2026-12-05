import type { ApiRow } from "../apiMap.ts";

export default [
  // ------------------------------------------------------------------ Models
  {
    group: "models",
    old: ["Model", "Model.fromGltfAsync"],
    next: ["ModelResource", "ModelPlacement"],
    supporting: [
      "ModelResourceOptions",
      "ModelGeometry",
      "ModelUsage",
      "modelUsage",
      "ModelInstances",
      "PlacementOptions",
      "DrawOptions",
      "DrawHandle",
      "MeshHandle",
      "MeshData",
      "GltfAsset",
      "InstanceOptions",
      "TransformHandle",
      "createBox",
      "HdrImage",
    ],
    status: "changed",
    note: "`viewer.loadModel` returns a resource you can place many times, and it's disposable, so a placement isn't a primitive you add to a collection.",
    snippet: "model",
  },
  {
    group: "models",
    next: ["ModelPool"],
    status: "new",
    note: "`ModelPool` draws one model at many points, for the nearest points a vector style passes.",
  },
  {
    group: "models",
    old: ["ModelComponents", "NodeTransformationProperty"],
    status: "absent",
    gap: "later",
    note: "A loaded model's components, and an entity's node transformations, aren't built. Animated content is noted for later.",
    source: "The design note docs/design/rendering-on-demand.md",
  },
  {
    group: "models",
    old: [
      "GltfGpmLocal",
      "AnchorPointDirect",
      "AnchorPointIndirect",
      "CorrelationGroup",
      "Spdcf",
      "StorageType",
    ],
    status: "absent",
    gap: "unknown",
    note: "The GPM extension's classes have no equivalent, and no plan covers them.",
  },
] satisfies readonly ApiRow[];
