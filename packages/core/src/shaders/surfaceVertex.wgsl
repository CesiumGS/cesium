// The surface shaders' vertex entry points (surface.slang): a unit of its
// own because their position must be `@invariant` (the opaque pass's depth,
// `vsDepth`, and its shading, `vs`, must agree to the bit: the shading tests
// for equal depth), which Slang doesn't emit. Everything else is Slang's:
// these put out what `surfaceVertex`, `surfacePointVertex`,
// `surfaceDepthVertex` and the patch pair return, at the locations
// surface.slang's fragment entry points read (`SurfaceVaryings`, in field
// order: test/linker.test.ts checks the two agree).

struct VsOut {
  @builtin(position) @invariant position: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
  @location(2) color: vec4f,
  @location(3) @interpolate(flat) ids: vec3u,
  @location(4) relPosition: vec3f,
  @location(5) tangent: vec4f,
  @location(6) airInscatter: vec3f,
  @location(7) airTransmittance: vec4f,
  @location(8) positionMC: vec3f,
  @location(9) named0: vec4f,
  @location(10) named1: vec4f,
  @location(11) named2: vec4f,
  @location(12) named3: vec4f,
};

fn vsOut(v: SurfaceVertex) -> VsOut {
  return VsOut(
    v.position, v.normal, v.uv, v.color, v.ids, v.relPosition, v.tangent,
    v.airInscatter, v.airTransmittance, v.positionMC,
    v.named0, v.named1, v.named2, v.named3,
  );
}

@vertex
fn vs(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsOut {
  return vsOut(surfaceVertex(vertexIndex, item));
}

@vertex
fn vsPoints(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsOut {
  return vsOut(surfacePointVertex(vertexIndex, item));
}

// How far a line is pulled toward the camera, as a fraction of its depth: it
// draws over the face it lies on (a b-rep's edge, a section's outline)
// without moving on screen. Lines take no pipeline depth bias (WebGPU
// requires it zero for them), and lifting them off the surface by a length
// moves them sideways by more pixels the closer the camera is. Only the
// depth changes: clip x, y and w, so the line's pixels are the same. Reverse
// Z: a larger depth is nearer. Measured on b-rep edges, a pull of 1e-3 still
// breaks them up along the faces' boundary; 4e-3 draws them whole.
const LINE_DEPTH_PULL: f32 = 4.0e-3;

@vertex
fn vsLines(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsOut {
  var v = surfaceVertex(vertexIndex, item);
  v.position.z = v.position.z * (1.0 + LINE_DEPTH_PULL);
  return vsOut(v);
}

@vertex
fn vsDepth(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsOut {
  return vsOut(surfaceDepthVertex(vertexIndex, item));
}

// A patch draw's (RecordFlags.patches): one instance a chunk of cells, the
// chunk (the record, a span, its cells' origin and counts) read from the
// draw's own list in place of the item list.
@vertex
fn vsPatch(@builtin(vertex_index) vertexIndex: u32, @location(0) chunk: vec4u) -> VsOut {
  return vsOut(surfacePatchVertex(vertexIndex, chunk));
}

@vertex
fn vsPatchDepth(@builtin(vertex_index) vertexIndex: u32, @location(0) chunk: vec4u) -> VsOut {
  return vsOut(surfacePatchDepthVertex(vertexIndex, chunk));
}

// The pick variant's (surface.slang, "the pick variant"): the same outputs
// and one more, the triangle number (flat), which the pick's fragment
// entries read (`PickVaryings`).
struct VsPickOut {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
  @location(2) color: vec4f,
  @location(3) @interpolate(flat) ids: vec3u,
  @location(4) relPosition: vec3f,
  @location(5) tangent: vec4f,
  @location(6) airInscatter: vec3f,
  @location(7) airTransmittance: vec4f,
  @location(8) positionMC: vec3f,
  @location(9) named0: vec4f,
  @location(10) named1: vec4f,
  @location(11) named2: vec4f,
  @location(12) named3: vec4f,
  @location(13) @interpolate(flat) triangle: u32,
};

fn vsPickOut(v: SurfaceVertex, triangle: u32) -> VsPickOut {
  return VsPickOut(
    v.position, v.normal, v.uv, v.color, v.ids, v.relPosition, v.tangent,
    v.airInscatter, v.airTransmittance, v.positionMC,
    v.named0, v.named1, v.named2, v.named3, triangle,
  );
}

// A mesh, non-indexed: `vertexIndex` runs over its indices, which the vertex
// stage reads itself.
@vertex
fn vsPick(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsPickOut {
  let v = surfacePickVertex(vertexIndex, item);
  return vsPickOut(v, surfacePickTriangle());
}

// A line, non-indexed as `vsPick`, pulled toward the camera as `vsLines`.
@vertex
fn vsLinesPick(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsPickOut {
  var v = surfacePickVertex(vertexIndex, item);
  v.position.z = v.position.z * (1.0 + LINE_DEPTH_PULL);
  return vsPickOut(v, surfacePickTriangle());
}

// A point draw's quads, as `vsPoints` (no triangle).
@vertex
fn vsPointsPick(@builtin(vertex_index) vertexIndex: u32, @location(0) item: u32) -> VsPickOut {
  return vsPickOut(surfacePointPickVertex(vertexIndex, item), 0xffffffffu);
}

@vertex
fn vsPatchPick(@builtin(vertex_index) vertexIndex: u32, @location(0) chunk: vec4u) -> VsPickOut {
  let v = surfacePatchPickVertex(vertexIndex, chunk);
  return vsPickOut(v, surfacePickTriangle());
}
