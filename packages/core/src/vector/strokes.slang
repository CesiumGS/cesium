// The stroke kind's draw: expand and cover (docs/design/vector-drawing.md,
// sections 3.3 and 4.2; CS-261, V2). strokeCull.slang listed the entries a
// view draws; each entry is `ENTRY_VERTICES` vertices, which pull their
// segment's vertices and neighbors from the world's vertex arena and build,
// in pixels on the screen, the pieces the CPU twin (vector/strokeGeometry.ts)
// builds, line for line:
//
//   vertices  0 to 5    the body's two triangles
//             6 to 8    the fill at the segment's start
//             9 to 11   the fill at its end
//             12 to 29  the fan: six triangles about the vertex, the join's
//                       wedge at the segment's end, or (a cap entry) a
//                       round cap's hw disc
//
// Each corner carries two distances to the shape's own outer edges, in
// pixels (`edge`); the fragment's coverage is clamp(min(edge) + 0.5, 0, 1).
// Opaque strokes write coverage as the sample mask, as points do; a
// translucent draw writes it into a layer with the `max` blend operation
// (`fsStrokeLayer`) that `fsStrokeComposite` puts over the scene once.

import common;
import cullTables;

struct StrokeCull {
  uint anchors;
  uint list;
  uint capacity;
  uint record;
  uint counter;
  uint batch;
  uint splat;
  float margin;
  float tiny;
  uint streams;
  uint stride;
  uint pad;
};

struct StrokeStyle {
  float4 color;    // linear RGB, then opacity
  float width;
  float miterLimit;
  uint join;       // 0 miter, 1 bevel, 2 round
  uint cap;        // 0 butt, 1 square, 2 round
  uint unit;       // 0 pixels, 1 meters
  float pad0;
  float pad1;
  float pad2;
};

// The view and the draw records come from cullTables (the records' one reader
// besides surface.slang, test/seams.test.ts: the per-draw constants seam).
// The draw's items are the draw group's, binding 1 (cullTables' own `items`
// is the cull's, at binding 3, and unused here).
[[vk::binding(1, 1)]] StructuredBuffer<DrawItem> drawItems;
[[vk::binding(2, 1)]] StructuredBuffer<float> vertices;
[[vk::binding(0, 2)]] ConstantBuffer<StrokeCull> strokeCull;
[[vk::binding(0, 3)]] ConstantBuffer<StrokeStyle> style;

static const uint FLAG_LAST = 1u;
static const uint FLAG_CUT = 2u;
static const uint FLAG_NEIGHBOR = 4u;
static const uint JOIN_MITER = 0u;
static const uint JOIN_BEVEL = 1u;
static const uint JOIN_ROUND = 2u;
static const uint CAP_BUTT = 0u;
static const uint CAP_SQUARE = 1u;
static const uint CAP_ROUND = 2u;
static const uint ENTRY_VERTICES = 30u;
static const uint FAN_STEPS = 6u;
// The pixels the geometry reaches past the true edge (strokeGeometry.ts FRINGE).
static const float FRINGE = 1.0;
static const float FAR = 1.0e4;
static const float PI = 3.14159265358979;

// --- the arena ----------------------------------------------------------------

uint vertexWords() {
  uint count, stride;
  vertices.GetDimensions(count, stride);
  return count;
}
float vertexWord(uint at) {
  return vertices[min(at, vertexWords() - 1u)];
}

struct Vertex {
  float3 position;   // camera-relative meters
  bool placed;
  uint row;
  uint flags;
};

Vertex loadVertex(DrawRecord r, DrawItem item, uint i) {
  Vertex v;
  v.position = float3(0.0);
  v.placed = false;
  v.row = 0u;
  v.flags = FLAG_LAST;
  if (i >= strokeCull.capacity) {
    return v;
  }
  uint a = r.positionOffset + i * 4u;
  float x = vertexWord(a);
  if (!(abs(x) < 1.0e37)) {
    return v;
  }
  v.position = mul(item.relModel, float4(x, vertexWord(a + 1u), vertexWord(a + 2u), 1.0)).xyz;
  v.placed = true;
  uint s = r.instanceStreams + i * r.instanceStride;
  v.row = asuint(vertexWord(s));
  v.flags = asuint(vertexWord(s + 1u));
  return v;
}

// --- the screen ---------------------------------------------------------------

// A point in pixels about the view's center (y up), its hw width in pixels
// and its depth.
struct Screen {
  float2 pixel;
  float hw;     // hw the width, px, at least hw a pixel
  float fade;     // the coverage's scale: a width under a pixel fades
  float depth;    // reverse-Z, as the rasterizer's
  float w;        // clip w, for the perspective
  bool ok;
};

float nearW() {
  return max(view.near, 1.0e-3);
}

/** Projects a camera-relative point; `ok` false where it is behind the near plane. */
Screen project(float3 c) {
  Screen s;
  float4 clip = mul(view.viewProj, float4(c, 1.0));
  s.ok = clip.w > nearW();
  float w = max(clip.w, nearW());
  float2 ndc = clip.xy / w;
  s.pixel = ndc * (view.viewport.xy * 0.5);
  s.depth = clip.z / w;
  s.w = w;
  // The width in pixels: as given, or meters at this distance.
  float px = style.width;
  if (style.unit == 1u) {
    px = style.width * 0.5 * view.viewport.y / max(view.lensRays.y * w, 1.0e-6);
  }
  float wide = max(px, 1.0);
  s.hw = wide * 0.5;
  s.fade = min(px, 1.0);
  return s;
}

/** The segment's endpoint `v`, moved along it to the near plane where it is behind. */
float3 clipToNear(float3 v, float3 other) {
  float wv = mul(view.viewProj, float4(v, 1.0)).w;
  float wo = mul(view.viewProj, float4(other, 1.0)).w;
  float lim = nearW();
  if (wv > lim || wo <= lim) {
    return v;
  }
  float t = (lim - wv) / (wo - wv);
  return lerp(v, other, clamp(t, 0.0, 1.0));
}

float2 leftOf(float2 d) {
  return float2(-d.y, d.x);
}
float2 norm2(float2 d) {
  float l = length(d);
  return l > 0.0 ? d / l : float2(1.0, 0.0);
}
float cross2(float2 a, float2 b) {
  return a.x * b.y - a.y * b.x;
}
float turnBetween(float2 d0, float2 d1) {
  return atan2(abs(cross2(d0, d1)), dot(d0, d1));
}
float innerReach(float hw, float turn) {
  return hw * tan(min(abs(turn), PI - 1.0e-4) * 0.5);
}

// --- the pieces -----------------------------------------------------------------

struct Corner {
  float2 at;
  float2 edge;   // the distances (dl, dr)
};

Corner corner(float2 at, float dl, float dr) {
  Corner c;
  c.at = at;
  c.edge = float2(dl, dr);
  return c;
}

/** A body end: its left and right corners, and which is the inner one. */
struct BodyEnd {
  float2 left;
  float2 right;
  bool joined;
  bool leftInner;
};

BodyEnd bodyEnd(float2 v, float hw, float2 d, bool hasOther, float2 other,
                float reach, bool atStart, bool squareCap) {
  BodyEnd e;
  float2 n = leftOf(d);
  float wide = hw + FRINGE;
  e.joined = hasOther;
  e.leftInner = false;
  if (!hasOther) {
    float shift = squareCap ? (hw + FRINGE) : 0.0;
    float2 outward = atStart ? d * -shift : d * shift;
    e.left = v + n * wide + outward;
    e.right = v - n * wide + outward;
    return e;
  }
  float2 dOther = atStart ? norm2(v - other) : norm2(other - v);
  float s = atStart ? sign(cross2(dOther, d)) : sign(cross2(d, dOther));
  float2 cutAlong = atStart ? d * reach : d * -reach;
  e.leftInner = s >= 0.0;
  float2 innerLeft = v + n * wide + cutAlong;
  float2 innerRight = v - n * wide + cutAlong;
  e.left = e.leftInner ? innerLeft : v + n * wide;
  e.right = e.leftInner ? v - n * wide : innerRight;
  return e;
}

// The join's outline path at the vertex `v` between directions `d0` and
// `d1`, point `k` of `FAN_STEPS + 1`, from outer corner to outer corner.
float2 joinPoint(float2 v, float hw, float2 d0, float2 d1, uint kind, uint k) {
  float s = cross2(d0, d1) >= 0.0 ? 1.0 : -1.0;
  float2 o0 = leftOf(d0) * -s;
  float2 o1 = leftOf(d1) * -s;
  float2 c0 = v + o0 * hw;
  float2 c1 = v + o1 * hw;
  float t = float(k) / float(FAN_STEPS);
  if (kind == JOIN_ROUND) {
    float a0 = atan2(o0.y, o0.x);
    float a1 = atan2(o1.y, o1.x);
    if (a1 - a0 > PI) {
      a1 -= 2.0 * PI;
    }
    if (a1 - a0 < -PI) {
      a1 += 2.0 * PI;
    }
    float a = a0 + (a1 - a0) * t;
    return v + float2(cos(a), sin(a)) * hw;
  }
  if (kind == JOIN_MITER) {
    float2 m = norm2(o0 + o1);
    float cosHalf = max(dot(m, o0), 1.0e-4);
    float2 tip = v + m * (hw / cosHalf);
    return t <= 0.5 ? lerp(c0, tip, t * 2.0) : lerp(tip, c1, t * 2.0 - 1.0);
  }
  return lerp(c0, c1, t);
}

// A round cap's hw disc about `v`, point `k`, `outward` the direction the
// line ends toward.
float2 capPoint(float2 v, float hw, float2 outward, uint k) {
  float2 nrm = leftOf(outward);
  float a = PI * float(k) / float(FAN_STEPS);
  return v + nrm * (hw * cos(a)) + outward * (hw * sin(a));
}

struct PathSpec {
  float2 apex;
  float hw;
  float2 d0;
  float2 d1;
  float2 outward;
  uint kind;     // join kind drawn; 3: a round cap's disc
  float radial;  // > 0: the arc's radius; 0: a polygon's chord
};

float2 pathPoint(PathSpec p, uint k) {
  k = min(k, FAN_STEPS);
  if (p.kind == 3u) {
    return capPoint(p.apex, p.hw, p.outward, k);
  }
  return joinPoint(p.apex, p.hw, p.d0, p.d1, p.kind, k);
}

/** The outward normal of chord `k` (away from the apex); zero length where it has none. */
float2 chordNormal(PathSpec p, int k) {
  if (k < 0 || k >= int(FAN_STEPS)) {
    return float2(0.0);
  }
  float2 q0 = pathPoint(p, uint(k));
  float2 q1 = pathPoint(p, uint(k) + 1u);
  float2 chord = q1 - q0;
  if (length(chord) < 1.0e-6) {
    return float2(0.0);
  }
  float2 n = leftOf(norm2(chord));
  if (dot(n, p.apex - q0) > 0.0) {
    n = -n;
  }
  return n;
}

/** Path point `k` pushed out by the fringe along the join of its two chords' offset lines. */
float2 pushedPoint(PathSpec p, uint k, uint chordOf) {
  float2 q = pathPoint(p, k);
  float2 own = chordNormal(p, int(chordOf));
  int otherChord = k == chordOf ? int(k) - 1 : int(k);
  float2 other = chordNormal(p, otherChord);
  if (dot(own, own) == 0.0) {
    return q;
  }
  float2 n0 = k == chordOf ? other : own;
  float2 n1 = k == chordOf ? own : other;
  if (dot(n0, n0) == 0.0 || dot(n1, n1) == 0.0) {
    return q + own * FRINGE;
  }
  return q + (n0 + n1) * (FRINGE / (1.0 + dot(n0, n1)));
}

/** Corner `c` (0: apex, 1, 2: the path points) of fan triangle `k`. */
Corner fanCorner(PathSpec p, uint k, uint c) {
  if (c == 0u) {
    // The apex carries the distance to the chord (a chord's, or the arc's radius).
    if (p.radial > 0.0) {
      return corner(p.apex, p.radial, FAR);
    }
    float2 n = chordNormal(p, int(k));
    if (dot(n, n) == 0.0) {
      return corner(p.apex, 0.0, FAR);
    }
    float h = -dot(n, p.apex - pathPoint(p, k));
    return corner(p.apex, h, FAR);
  }
  uint at = k + (c - 1u);
  if (p.radial > 0.0) {
    float2 a = pathPoint(p, k) - p.apex;
    float2 b = pathPoint(p, k + 1u) - p.apex;
    float step = acos(clamp(dot(norm2(a), norm2(b)), -1.0, 1.0));
    float grow = (p.radial + FRINGE) / cos(step * 0.5);
    float2 r = p.apex + norm2(pathPoint(p, at) - p.apex) * grow;
    return corner(r, p.radial - grow, FAR);
  }
  float2 n = chordNormal(p, int(k));
  if (dot(n, n) == 0.0) {
    return corner(p.apex, 0.0, FAR);
  }
  return corner(pushedPoint(p, at, k), -FRINGE, FAR);
}

// --- the vertex stage -----------------------------------------------------------

struct StrokeVertex {
  float4 position : SV_Position;
  float2 edge : EDGE;
  nointerpolation float fade : FADE;
  nointerpolation uint feature : FEATURE;
};

StrokeVertex hidden() {
  StrokeVertex o;
  o.position = float4(2.0, 2.0, 2.0, 1.0);
  o.edge = float2(0.0);
  o.fade = 0.0;
  o.feature = 0u;
  return o;
}

[shader("vertex")]
StrokeVertex vsStrokes(uint vertexIndex : SV_VertexID, uint itemIndex : ITEM) {
  return strokeVertex(vertexIndex, itemIndex);
}

// The pick window's (scene/pickWindow.ts; render/view/pickDomain.ts): the
// same vertex, from the view's clip space into the window's. The window's
// view block holds the window in `iblFrame[0]`: its center in the view's
// NDC (xy) and its half size (zw). A hidden vertex stays outside the clip
// volume (its z is past w).
[shader("vertex")]
StrokeVertex vsStrokesPick(uint vertexIndex : SV_VertexID, uint itemIndex : ITEM) {
  StrokeVertex o = strokeVertex(vertexIndex, itemIndex);
  float4 window = view.iblFrame[0];
  o.position.xy = (o.position.xy - window.xy * o.position.w) / window.zw;
  return o;
}

StrokeVertex strokeVertex(uint vertexIndex, uint itemIndex) {
  uint entry = vertexIndex / ENTRY_VERTICES;
  uint v = vertexIndex % ENTRY_VERTICES;
  DrawItem item = drawItems[itemIndex];
  DrawRecord r = drawRecord(item.record);
  uint word = asuint(vertexWord(r.uvOffset + entry));
  uint seg = word & 0x3fffffffu;
  uint kind = word >> 30u;       // 0 body and join, 1 start cap, 2 end cap
  bool capEntry = kind != 0u;

  Vertex va = loadVertex(r, item, seg);
  Vertex vb = loadVertex(r, item, seg + 1u);
  if (!va.placed || !vb.placed) {
    return hidden();
  }
  // Behind the near plane: the segment is cut there.
  float3 ca = clipToNear(va.position, vb.position);
  float3 cb = clipToNear(vb.position, va.position);
  Screen a = project(ca);
  Screen b = project(cb);
  if (!a.ok || !b.ok) {
    return hidden();
  }
  float2 ab = b.pixel - a.pixel;
  float segLength = length(ab);
  float2 d = norm2(ab);

  // Its neighbors, where the line continues.
  bool startsLine = seg == 0u;
  Vertex vp = loadVertex(r, item, seg == 0u ? 0u : seg - 1u);
  if (seg > 0u) {
    startsLine = (vp.flags & FLAG_LAST) != 0u || !vp.placed;
  }
  Vertex vn = loadVertex(r, item, seg + 2u);
  bool nextExists = (vb.flags & FLAG_LAST) == 0u && vn.placed;
  bool prevExists = !startsLine;
  bool cutStart = (va.flags & FLAG_CUT) != 0u;
  bool cutEnd = (vb.flags & FLAG_CUT) != 0u;
  bool joinedStart = prevExists && !cutStart;
  bool joinedEnd = nextExists && !cutEnd;
  Screen p = project(vp.position);
  Screen n = project(vn.position);
  joinedStart = joinedStart && p.ok;
  joinedEnd = joinedEnd && n.ok;
  bool capStart = startsLine && !cutStart;
  bool capEnd = !nextExists && !cutEnd;
  float fade = a.fade;

  uint cap = style.cap;
  float hA = a.hw;
  float hB = b.hw;

  float reachA = 0.0;
  float reachB = 0.0;
  if (joinedStart) {
    reachA = innerReach(hA, turnBetween(norm2(a.pixel - p.pixel), d));
  }
  if (joinedEnd) {
    reachB = innerReach(hB, turnBetween(d, norm2(n.pixel - b.pixel)));
  }
  if (reachA + reachB > segLength) {
    reachA = 0.0;
    reachB = 0.0;
  }
  BodyEnd ea = bodyEnd(a.pixel, hA, d, joinedStart, p.pixel, reachA, true,
                       cap == CAP_SQUARE && capStart);
  BodyEnd eb = bodyEnd(b.pixel, hB, d, joinedEnd, n.pixel, reachB, false,
                       cap == CAP_SQUARE && capEnd);

  Corner result;
  float depth = a.depth;
  float wClip = a.w;
  bool drawn = true;
  if (v < 6u) {
    // The body: AL, AR, BL; BL, AR, BR.
    uint corners[6] = { 0u, 1u, 2u, 2u, 1u, 3u };
    uint c = corners[v];
    if (capEntry) {
      drawn = false;
    }
    if (c == 0u) {
      result = corner(ea.left, -FRINGE, 2.0 * hA + FRINGE);
    } else if (c == 1u) {
      result = corner(ea.right, 2.0 * hA + FRINGE, -FRINGE);
    } else if (c == 2u) {
      result = corner(eb.left, -FRINGE, 2.0 * hB + FRINGE);
      depth = b.depth;
      wClip = b.w;
    } else {
      result = corner(eb.right, 2.0 * hB + FRINGE, -FRINGE);
      depth = b.depth;
      wClip = b.w;
    }
  } else if (v < 12u) {
    // The fill at A (6 to 8) or at B (9 to 11): the cut's triangle to the
    // vertex: (outer corner, vertex, inner corner).
    bool atB = v >= 9u;
    uint c = (v - 6u) % 3u;
    BodyEnd e = atB ? eb : ea;
    float2 at = atB ? b.pixel : a.pixel;
    float h = atB ? hB : hA;
    if (atB) {
      depth = b.depth;
      wClip = b.w;
    }
    if (capEntry || !e.joined) {
      drawn = false;
    }
    Corner leftC = corner(e.left, -FRINGE, 2.0 * h + FRINGE);
    Corner rightC = corner(e.right, 2.0 * h + FRINGE, -FRINGE);
    Corner point = corner(at, h, h);
    Corner outerC = e.leftInner ? rightC : leftC;
    Corner innerC = e.leftInner ? leftC : rightC;
    result = c == 0u ? outerC : (c == 1u ? point : innerC);
  } else {
    uint k = (v - 12u) / 3u;
    uint c = (v - 12u) % 3u;
    PathSpec spec;
    spec.radial = 0.0;
    spec.d0 = d;
    spec.d1 = d;
    spec.outward = d;
    if (capEntry) {
      bool atEnd = kind == 2u;
      spec.apex = atEnd ? b.pixel : a.pixel;
      spec.hw = atEnd ? hB : hA;
      spec.outward = atEnd ? d : -d;
      spec.kind = 3u;
      spec.radial = spec.hw;
      if (atEnd) {
        depth = b.depth;
        wClip = b.w;
      }
      if (cap != CAP_ROUND) {
        drawn = false;
      }
    } else {
      spec.apex = b.pixel;
      spec.hw = hB;
      spec.d1 = joinedEnd ? norm2(n.pixel - b.pixel) : d;
      float turn = turnBetween(d, spec.d1);
      uint joinKind = style.join;
      if (joinKind == JOIN_MITER &&
          1.0 / cos(min(turn, PI - 1.0e-4) * 0.5) > style.miterLimit) {
        joinKind = JOIN_BEVEL;
      }
      spec.kind = joinKind;
      spec.radial = joinKind == JOIN_ROUND ? hB : 0.0;
      depth = b.depth;
      wClip = b.w;
      if (!joinedEnd || turn <= 1.0e-6) {
        drawn = false;
      }
    }
    result = fanCorner(spec, k, c);
  }
  if (!drawn) {
    return hidden();
  }
  StrokeVertex o;
  float2 ndc = result.at / (view.viewport.xy * 0.5);
  o.position = float4(ndc * wClip, depth * wClip, wClip);
  o.edge = result.edge;
  o.fade = fade;
  uint first = r.featureId;
  o.feature = first == 0u ? 0u : first + va.row;
  return o;
}

// --- the fragment stages ----------------------------------------------------------

float coverageOf(float2 edge, float fade) {
  return clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0) * fade;
}

struct FsStrokesOut {
  float4 color : SV_Target0;
  uint2 featureId : SV_Target1;
  float4 display : SV_Target2;
  uint mask : SV_Coverage;
};

// An opaque stroke (the opaque pass): coverage as the share of the pixel's
// four samples, as a point's (surface.slang `fsPoints`); the samples covered
// turn with the pixel, so overlapping strokes mix.
[shader("fragment")]
FsStrokesOut fsStrokes(StrokeVertex in) {
  float coverage = coverageOf(in.edge, in.fade) * style.color.a;
  uint samples = uint(round(clamp(coverage, 0.0, 1.0) * 4.0));
  if (samples == 0u) {
    discard;
  }
  uint turn = (uint(in.position.x) + 2u * uint(in.position.y)) % 4u;
  uint covered = (1u << samples) - 1u;
  FsStrokesOut out;
  out.mask = ((covered << turn) | (covered >> (4u - turn))) & 15u;
  out.featureId = uint2(in.feature & 0xffffu, in.feature >> 16u);
  out.color = float4(0.0);
  out.display = float4(style.color.rgb, 1.0);
  return out;
}

// A stroke in the pick window (`strokes.pick`): picked where the opaque
// pass's sample 0 would be covered (`fsStrokes`' coverage, turned with the
// pixel), so the window names what the ID target holds. Its coverage alone,
// not times its opacity: a translucent stroke is picked where it shows, as
// a blended surface is, unless it has no pick IDs (feature 0), which a pick
// sees through. The window's targets (render/layout.ts `PICK_FORMATS`): no
// draw (its record isn't a varying here), the feature, no triangle.
static const uint PICK_SIZE = 3u; // render/layout.ts `PICK_SIZE`
static const uint NO_ID = 0xffffffffu;

struct StrokePickOut {
  uint4 ids : SV_Target0;
  float4 domain : SV_Target1;
};

[shader("fragment")]
StrokePickOut fsStrokesPick(StrokeVertex in) {
  float coverage = coverageOf(in.edge, in.fade);
  uint samples = uint(round(clamp(coverage, 0.0, 1.0) * 4.0));
  // The window's pixel as the view's (surface.slang `pickFramePixel`).
  float4 window = view.iblFrame[0];
  float2 ndc = in.position.xy / float(PICK_SIZE) * float2(2.0, -2.0) + float2(-1.0, 1.0);
  float2 pixel = ((window.xy + ndc * window.zw) * float2(0.5, -0.5) + 0.5) * view.viewport.xy;
  uint turn = (uint(pixel.x) + 2u * uint(pixel.y)) % 4u;
  bool sample0 = samples > 0u && (turn == 0u || samples > 4u - turn);
  if (!sample0 || (style.color.a < 1.0 && in.feature == 0u)) {
    discard;
  }
  StrokePickOut out;
  out.ids = uint4(NO_ID, in.feature, NO_ID, 0u);
  out.domain = float4(0.0);
  return out;
}

// A translucent stroke's layer: premultiplied color and coverage times
// opacity into a layer that blends with `max`, so every piece of the draw
// that covers a sample leaves the one value there. Each sample tests the
// scene's depth itself (the layer's own depth attachment keeps the
// nearest piece).
[[vk::binding(1, 2)]] Texture2DMS<float> sceneDepth;

[shader("fragment")]
float4 fsStrokeLayer(StrokeVertex in, uint sampleIndex : SV_SampleIndex) : SV_Target0 {
  int2 pixel = int2(in.position.xy);
  float scene = sceneDepth.Load(pixel, int(sampleIndex & 3u));
  // Reverse-Z: a larger depth is nearer; behind the scene draws nothing.
  if (in.position.z < scene) {
    discard;
  }
  float alpha = coverageOf(in.edge, in.fade) * style.color.a;
  if (alpha <= 0.0) {
    discard;
  }
  return float4(style.color.rgb * alpha, alpha);
}

// The layer over the scene, once: each pixel's four samples' premultiplied
// color and alpha averaged, put over the opaque pass's targets as the
// translucent composite does (composite.slang): darkening the scene by the
// alpha, and adding the color to the display target.
[[vk::binding(1, 0)]] Texture2DMS<float4> layer;

struct CompositeOut {
  float4 scene : SV_Target0;
  float4 display : SV_Target1;
};

[shader("vertex")]
float4 vsComposite(uint i : SV_VertexID) : SV_Position {
  float2 uv = float2(float((i << 1u) & 2u), float(i & 2u));
  return float4(uv * 2.0 - 1.0, 0.0, 1.0);
}

[shader("fragment")]
CompositeOut fsStrokeComposite(float4 frag : SV_Position) {
  int2 pixel = int2(frag.xy);
  float4 sum = float4(0.0);
  for (int s = 0; s < 4; s++) {
    sum += layer.Load(pixel, s);
  }
  float4 mean = sum * 0.25;
  if (!(mean.a > 0.0)) {
    discard;
  }
  CompositeOut out;
  out.scene = float4(0.0, 0.0, 0.0, mean.a);
  out.display = float4(mean.rgb, mean.a);
  return out;
}
