import type { ApiRow } from "../apiMap.ts";
import { NON_GOALS } from "../apiSources.ts";

export default [
  // -------------------------------------------------- Primitives and geometry
  {
    group: "primitives",
    old: [
      "Primitive",
      "PrimitiveCollection",
      "GroundPrimitive",
      "GroundPolylinePrimitive",
      "GroundPolylineGeometry",
      "ViewportQuad",
      "DebugCameraPrimitive",
      "DebugModelMatrixPrimitive",
      "createTangentSpaceDebugPrimitive",
      "ColorGeometryInstanceAttribute",
      "ComponentDatatype",
      "DistanceDisplayConditionGeometryInstanceAttribute",
      "GeometryFactory",
      "IndexDatatype",
      "Packable",
      "PackableForInterpolation",
      "PolygonHierarchy",
      "ArcType",
      "CornerType",
      "ShowGeometryInstanceAttribute",
      "VertexFormat",
      "WindingOrder",
    ],
    family:
      "Geometry$|^GeometryAttribute|^GeometryInstance|^GeometryPipeline|^Primitive(Pipeline|Type)|OutlineGeometry$",
    familyLabel: "Geometry classes",
    status: "absent",
    gap: "later",
    note: "No `Primitive` or geometry classes: draws go through `world.addMesh` and `world.addDraw`, or a model, so apps must build their own mesh data.",
    source: NON_GOALS,
  },
  {
    group: "primitives",
    old: ["SensorVolumePortionToDisplay"],
    status: "absent",
    gap: "unknown",
    note: "Sensor volumes aren't built, and no plan covers them.",
  },
] satisfies readonly ApiRow[];
