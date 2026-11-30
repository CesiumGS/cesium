// The stroke kind's cull (docs/design/vector-drawing.md, sections 3.3 and
// 4.2; CS-261, V2): in each view, a thread a segment lists the segments in
// or near the view, and the round caps that need a fan, into the draw's list
// (the world's vertex arena), and `writeStrokeArgs` writes the draw's
// arguments from the count. strokes.slang draws from the list.
//
// A stroke set is a point mesh (World.addPointMesh, kind "stroke"): vertex
// `i`'s anchor is four floats (x, y, z meters in its draw's frame, then the
// distance along its piece), its properties two words (its feature row, and
// its flags). Segment `i` joins vertex `i` to `i + 1`. The flags:
//
//   LAST      the vertex ends its polyline (no segment follows it);
//   CUT       the source cut the line here, at a tile's edge: no cap and
//             no join there;
//   NEIGHBOR  a vertex repeated on each side of a split (the job that
//             builds records, docs/design/vector-drawing.md section 3.1):
//             a join reads it, but it draws no segment, cap or join of its
//             own.
//
// Every loop is bounded by a constant and every index clamped
// (AGENTS.md, "GPU safety"). The list holds three words for a vertex, the
// most a segment lists (its body and its two caps), so no entry is dropped;
// a write past it is still refused.

import common;
import cullTables;

struct StrokeCull {
  uint anchors;    // arena word of vertex 0's anchor (four floats a vertex)
  uint list;       // arena word of the draw's list (an entry each)
  uint capacity;   // vertices
  uint record;     // the draw's record: its transform places the vertices
  uint counter;    // the draw's slot in `strokeCounts`
  uint batch;      // the draw's batch: its indirect arguments
  uint splat;      // (the point kind's; 0)
  float margin;    // pixels past the edges a stroke may reach
  float tiny;
  uint streams;    // arena word of vertex 0's properties: row, flags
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

[[vk::binding(0, 2)]] ConstantBuffer<StrokeCull> strokeCull;
[[vk::binding(1, 2)]] RWStructuredBuffer<uint> arena;
[[vk::binding(2, 2)]] RWStructuredBuffer<Atomic<uint>> strokeCounts;
[[vk::binding(0, 3)]] ConstantBuffer<StrokeStyle> style;

static const uint FLAG_LAST = 1u;
static const uint FLAG_CUT = 2u;
static const uint FLAG_NEIGHBOR = 4u;
static const uint CAP_ROUND = 2u;
static const uint CAP_START = 1u << 30u;
static const uint CAP_END = 2u << 30u;
// Vertices a list entry draws (strokes.slang ENTRY_VERTICES).
static const uint ENTRY_VERTICES = 30u;
// Entries a vertex lists at most: its segment's body, and its two caps.
static const uint ENTRIES_PER_VERTEX = 3u;

/** Word `at` of the arena, at most its last: the offsets are data. */
uint arenaWord(uint at) {
  uint words, stride;
  arena.GetDimensions(words, stride);
  return arena[min(at, words - 1u)];
}

uint flagsOf(uint i) {
  if (i >= strokeCull.capacity) {
    return FLAG_LAST;
  }
  return arenaWord(strokeCull.streams + i * strokeCull.stride + 1u);
}

/** Whether vertex `i` is placed: in the set, and its anchor's x finite (a hidden one's isn't). */
bool isPlaced(uint i) {
  if (i >= strokeCull.capacity) {
    return false;
  }
  return abs(asfloat(arenaWord(strokeCull.anchors + i * 4u))) < 1e37;
}

/** Vertex `i` camera-relative, or w 0 where it isn't drawn (never placed, or hidden). */
float4 placeVertex(uint i) {
  if (!isPlaced(i)) {
    return float4(0.0);
  }
  uint a = strokeCull.anchors + i * 4u;
  DrawRecord r = drawRecord(strokeCull.record);
  Transform t = transforms[r.transform];
  if (anchorEye(t).eyeHi.w > 0.5) {
    return float4(0.0);
  }
  float3 c = mul(relativeMatrix(t),
                 float4(asfloat(arenaWord(a)), asfloat(arenaWord(a + 1u)), asfloat(arenaWord(a + 2u)), 1.0))
                 .xyz;
  return float4(c, 1.0);
}

groupshared Atomic<uint> entriesKept;
groupshared uint entriesBase;

[shader("compute")]
[numthreads(64, 1, 1)]
void cullStrokes(uint3 gid : SV_DispatchThreadID, uint lane : SV_GroupIndex) {
  if (lane == 0u) {
    entriesKept.store(0u);
  }
  GroupMemoryBarrierWithGroupSync();
  uint i = gid.x + gid.y * WorkgroupCount().x * 64u;
  uint entries = 0u;
  bool capStart = false;
  bool capEnd = false;
  uint here = flagsOf(i);
  uint after = flagsOf(i + 1u);
  // A segment: neither vertex a neighbor only, and `i` not a polyline's last.
  bool segment = i + 1u < strokeCull.capacity &&
                 (here & (FLAG_LAST | FLAG_NEIGHBOR)) == 0u &&
                 (after & FLAG_NEIGHBOR) == 0u;
  if (segment) {
    float4 a = placeVertex(i);
    float4 b = placeVertex(i + 1u);
    if (a.w > 0.0 && b.w > 0.0) {
      // Its bounding sphere against the view's planes, grown by what its
      // width reaches: pixels at its distance, or meters.
      float3 mid = (a.xyz + b.xyz) * 0.5;
      float radius = length(b.xyz - a.xyz) * 0.5;
      float pixels = strokeCull.margin + (style.unit == 0u ? style.width : 0.0);
      float meters = style.unit == 0u ? 0.0 : style.width * 0.5;
      float slack = radius + meters +
                    (length(mid) + abs(view.lensOrigins.y)) * pixels * 2.0 * view.viewport.w;
      bool inView = true;
      for (uint p = 0u; p < 5u; p++) {
        float4 plane = view.planes[p];
        if (dot(plane.xyz, mid) + plane.w < -slack) {
          inView = false;
        }
      }
      if (inView) {
        entries = 1u;
        if (style.cap == CAP_ROUND) {
          // A cap where the line has no vertex before it (and the source
          // didn't cut it here), and where it has none after. A vertex
          // that isn't placed is none: strokes.slang `vsStrokes` reads the
          // same (strokeGeometry.ts `segmentRole`).
          bool startsLine = i == 0u || (flagsOf(i - 1u) & FLAG_LAST) != 0u ||
                            !isPlaced(i - 1u);
          capStart = startsLine && (here & FLAG_CUT) == 0u;
          bool endsLine = (after & FLAG_LAST) != 0u || !isPlaced(i + 2u);
          capEnd = endsLine && (after & FLAG_CUT) == 0u;
          entries += (capStart ? 1u : 0u) + (capEnd ? 1u : 0u);
        }
      }
    }
  }
  // Its place in the list: counted per workgroup, then one global add per
  // workgroup, as the point cull's.
  uint local = 0u;
  if (entries > 0u) {
    local = entriesKept.add(entries);
  }
  GroupMemoryBarrierWithGroupSync();
  if (lane == 0u) {
    entriesBase = strokeCounts[strokeCull.counter].add(entriesKept.load());
  }
  GroupMemoryBarrierWithGroupSync();
  if (entries > 0u) {
    uint listCapacity = strokeCull.capacity * ENTRIES_PER_VERTEX;
    uint at = entriesBase + local;
    uint words[ENTRIES_PER_VERTEX];
    words[0] = i;
    words[1] = capStart ? (i | CAP_START) : (i | CAP_END);
    words[2] = i | CAP_END;
    // Body first, then a start cap, then an end cap (when both: both).
    uint count = min(entries, ENTRIES_PER_VERTEX);
    // The arena's own length bounds the index again (the list's place is data).
    uint arenaWords, arenaStride;
    arena.GetDimensions(arenaWords, arenaStride);
    for (uint e = 0u; e < ENTRIES_PER_VERTEX; e++) {
      if (e >= count || at + e >= listCapacity) {
        break;
      }
      arena[min(strokeCull.list + at + e, arenaWords - 1u)] = words[e];
    }
  }
}

/** The draw's indirect arguments: `ENTRY_VERTICES` vertices an entry. */
[shader("compute")]
[numthreads(1, 1, 1)]
void writeStrokeArgs() {
  uint a = argumentSlot(strokeCull.batch);
  // `writeDrawArgs` counted the record's item: 1 where it passed this
  // view's cull (and its view mask), else 0.
  bool shown = countedInstances(a) > 0u;
  uint entries = min(strokeCounts[strokeCull.counter].load(),
                     strokeCull.capacity * ENTRIES_PER_VERTEX);
  storeArgument(a, 0u, shown ? entries * ENTRY_VERTICES : 0u);
  storeArgument(a, 1u, shown ? 1u : 0u);
  storeArgument(a, 2u, 0u);
  storeArgument(a, 3u, 0u);
}
