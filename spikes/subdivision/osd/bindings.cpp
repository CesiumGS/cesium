// CS-577's OpenSubdiv route: a quad control mesh in, bicubic Bézier patches
// out, through OpenSubdiv's Far (feature-adaptive refinement and its patch
// table). Built to WebAssembly by build.sh, outside the repository; nothing
// built from it is committed.
//
// One call converts: the topology refiner (Catmull-Clark, boundary edges and
// corners sharp, as USD's default "edgeAndCorner"), adaptive refinement to
// `level`, the patch table with B-spline end caps (every patch is then a
// bicubic polynomial patch, the shape the GPU's patch path draws), the
// refined vertices and the local points, and each patch's Bézier net,
// found by interpolating the patch at 4 × 4 parameters (exact for a
// polynomial bicubic, whatever its boundary mask).
//
// A second build of the same mesh with Gregory end caps at a high level is
// the accuracy reference: `osd_evaluate` returns its points and
// derivatives at (face, u, v), each face's parameters as OpenSubdiv's ptex
// faces have them (corner 0 at (0, 0), u toward corner 1, v toward corner 3).
#include <emscripten/emscripten.h>
#include <emscripten/heap.h>

#include <opensubdiv/far/patchMap.h>
#include <opensubdiv/far/patchTable.h>
#include <opensubdiv/far/patchTableFactory.h>
#include <opensubdiv/far/primvarRefiner.h>
#include <opensubdiv/far/topologyDescriptor.h>
#include <opensubdiv/far/topologyRefinerFactory.h>

#include <malloc.h>

#include <cstring>
#include <vector>

using namespace OpenSubdiv;

namespace {

struct Point {
  void Clear(void* = nullptr) { p[0] = p[1] = p[2] = 0.0; }
  void AddWithWeight(Point const& src, double w) {
    p[0] += w * src.p[0];
    p[1] += w * src.p[1];
    p[2] += w * src.p[2];
  }
  double p[3];
};

// The inverse of the 4 × 4 matrix of cubic Bernstein values at 0, 1/3,
// 2/3 and 1: Bézier points from a cubic's values at those parameters.
const double kInverse[4][4] = {
    {1.0, 0.0, 0.0, 0.0},
    {-5.0 / 6.0, 3.0, -1.5, 1.0 / 3.0},
    {1.0 / 3.0, -1.5, 3.0, -5.0 / 6.0},
    {0.0, 0.0, 0.0, 1.0},
};

struct Conversion {
  Far::TopologyRefiner* refiner = nullptr;
  Far::PatchTable* table = nullptr;
  Far::PatchMap* map = nullptr;
  std::vector<Point> points;
  // Per patch: 16 control points (x, y, z), u fastest.
  std::vector<double> bezier;
  // Per patch: face, depth, u index, v index (the patch spans
  // [u, u + 1] × [v, v + 1] / 2^depth of its face).
  std::vector<int> params;
  // Milliseconds: create, refine, table, points, bezier.
  double times[5] = {0, 0, 0, 0, 0};
};

Far::TopologyRefiner* createRefiner(int vertexCount, int faceCount,
                                    const int* counts, const int* indices) {
  Sdc::Options sdc;
  sdc.SetVtxBoundaryInterpolation(Sdc::Options::VTX_BOUNDARY_EDGE_AND_CORNER);
  Far::TopologyDescriptor descriptor;
  descriptor.numVertices = vertexCount;
  descriptor.numFaces = faceCount;
  descriptor.numVertsPerFace = counts;
  descriptor.vertIndicesPerFace = indices;
  using Factory = Far::TopologyRefinerFactory<Far::TopologyDescriptor>;
  return Factory::Create(descriptor,
                         Factory::Options(Sdc::SCHEME_CATMARK, sdc));
}

}  // namespace

extern "C" {

// Converts the mesh. endCap: 0 B-spline (Bézier output), 1 Gregory (the
// reference: no Bézier output, evaluation only). Returns a handle, or 0.
EMSCRIPTEN_KEEPALIVE
Conversion* osd_convert(int vertexCount, int faceCount, const int* counts,
                        const int* indices, const double* positions, int level,
                        int endCap) {
  auto* c = new Conversion();
  double t0 = emscripten_get_now();
  c->refiner = createRefiner(vertexCount, faceCount, counts, indices);
  if (!c->refiner) {
    delete c;
    return nullptr;
  }
  double t1 = emscripten_get_now();
  Far::PatchTableFactory::Options options(level);
  options.SetPatchPrecision<double>();
  options.useInfSharpPatch = true;
  options.generateVaryingTables = false;
  options.SetEndCapType(
      endCap == 0 ? Far::PatchTableFactory::Options::ENDCAP_BSPLINE_BASIS
                  : Far::PatchTableFactory::Options::ENDCAP_GREGORY_BASIS);
  c->refiner->RefineAdaptive(options.GetRefineAdaptiveOptions());
  double t2 = emscripten_get_now();
  c->table = Far::PatchTableFactory::Create(*c->refiner, options);
  double t3 = emscripten_get_now();

  int refined = c->refiner->GetNumVerticesTotal();
  int local = c->table->GetNumLocalPoints();
  c->points.resize(refined + local);
  std::memcpy(c->points.data(), positions, sizeof(double) * 3 * vertexCount);
  Far::PrimvarRefinerReal<double> primvars(*c->refiner);
  Point* src = c->points.data();
  for (int l = 1; l < c->refiner->GetNumLevels(); ++l) {
    Point* dst = src + c->refiner->GetLevel(l - 1).GetNumVertices();
    primvars.Interpolate(l, src, dst);
    src = dst;
  }
  if (local) {
    c->table->GetLocalPointStencilTable<double>()->UpdateValues(
        c->points.data(), c->points.data() + refined);
  }
  double t4 = emscripten_get_now();

  if (endCap == 0) {
    int total = c->table->GetNumPatchesTotal();
    c->bezier.resize(size_t(total) * 48);
    c->params.resize(size_t(total) * 4);
    double w[20];
    double values[16][3];
    Far::PatchTable::PatchHandle handle;
    int patch = 0;
    for (int a = 0; a < c->table->GetNumPatchArrays(); ++a) {
      int n = c->table->GetNumPatches(a);
      int cvCount = c->table->GetPatchArrayDescriptor(a).GetNumControlVertices();
      for (int i = 0; i < n; ++i, ++patch) {
        handle.arrayIndex = a;
        handle.patchIndex = patch;
        handle.vertIndex = i * cvCount;
        Far::PatchParam param = c->table->GetPatchParam(a, i);
        Far::ConstIndexArray cvs = c->table->GetPatchVertices(a, i);
        for (int j = 0; j < 4; ++j) {
          for (int k = 0; k < 4; ++k) {
            double u = k / 3.0;
            double v = j / 3.0;
            param.Unnormalize(u, v);
            c->table->EvaluateBasis(handle, u, v, w);
            double* out = values[j * 4 + k];
            out[0] = out[1] = out[2] = 0.0;
            for (int m = 0; m < cvs.size(); ++m) {
              const double* p = c->points[cvs[m]].p;
              out[0] += w[m] * p[0];
              out[1] += w[m] * p[1];
              out[2] += w[m] * p[2];
            }
          }
        }
        // Bézier = K · values · Kᵀ, per coordinate (K the inverse above).
        double* net = &c->bezier[size_t(patch) * 48];
        for (int j = 0; j < 4; ++j) {
          for (int k = 0; k < 4; ++k) {
            for (int d = 0; d < 3; ++d) {
              double s = 0.0;
              for (int a2 = 0; a2 < 4; ++a2) {
                for (int b2 = 0; b2 < 4; ++b2) {
                  s += kInverse[j][a2] * kInverse[k][b2] * values[a2 * 4 + b2][d];
                }
              }
              net[(j * 4 + k) * 3 + d] = s;
            }
          }
        }
        int* p = &c->params[size_t(patch) * 4];
        p[0] = param.GetFaceId();
        p[1] = param.GetDepth();
        p[2] = param.GetU();
        p[3] = param.GetV();
      }
    }
  } else {
    c->map = new Far::PatchMap(*c->table);
  }
  double t5 = emscripten_get_now();
  c->times[0] = t1 - t0;
  c->times[1] = t2 - t1;
  c->times[2] = t3 - t2;
  c->times[3] = t4 - t3;
  c->times[4] = t5 - t4;
  return c;
}

EMSCRIPTEN_KEEPALIVE int osd_patch_count(Conversion* c) {
  return int(c->params.size() / 4);
}
EMSCRIPTEN_KEEPALIVE const double* osd_bezier(Conversion* c) {
  return c->bezier.data();
}
EMSCRIPTEN_KEEPALIVE const int* osd_params(Conversion* c) {
  return c->params.data();
}
EMSCRIPTEN_KEEPALIVE const double* osd_times(Conversion* c) { return c->times; }
// The patch table's own patch count (both end-cap kinds).
EMSCRIPTEN_KEEPALIVE int osd_table_patches(Conversion* c) {
  return c->table->GetNumPatchesTotal();
}
EMSCRIPTEN_KEEPALIVE int osd_levels(Conversion* c) {
  return c->refiner->GetNumLevels();
}
EMSCRIPTEN_KEEPALIVE int osd_point_count(Conversion* c) {
  return int(c->points.size());
}

// Points and first derivatives (in the face's (u, v)) at `count` samples:
// faces[i], uv[2i], uv[2i + 1]. Writes 9 doubles per sample (P, Pu, Pv).
// Returns the samples found (a reference build only).
EMSCRIPTEN_KEEPALIVE int osd_evaluate(Conversion* c, int count,
                                      const int* faces, const double* uv,
                                      double* out) {
  if (!c->map) {
    return 0;
  }
  double w[20], wu[20], wv[20];
  int found = 0;
  for (int i = 0; i < count; ++i) {
    double u = uv[2 * i];
    double v = uv[2 * i + 1];
    double* o = out + size_t(i) * 9;
    std::memset(o, 0, sizeof(double) * 9);
    const Far::PatchTable::PatchHandle* h = c->map->FindPatch(faces[i], u, v);
    if (!h) {
      continue;
    }
    ++found;
    c->table->EvaluateBasis(*h, u, v, w, wu, wv);
    Far::ConstIndexArray cvs = c->table->GetPatchVertices(*h);
    for (int m = 0; m < cvs.size(); ++m) {
      const double* p = c->points[cvs[m]].p;
      for (int d = 0; d < 3; ++d) {
        o[d] += w[m] * p[d];
        o[3 + d] += wu[m] * p[d];
        o[6 + d] += wv[m] * p[d];
      }
    }
  }
  return found;
}

// Bytes malloc holds now, and the linear memory's size (its high-water
// mark: WebAssembly memory only grows).
EMSCRIPTEN_KEEPALIVE int osd_heap_in_use() {
  struct mallinfo info = mallinfo();
  return info.uordblks;
}
// The most malloc has held from the system at once (dlmalloc's footprint).
EMSCRIPTEN_KEEPALIVE int osd_heap_peak() {
  struct mallinfo info = mallinfo();
  return info.usmblks;
}
EMSCRIPTEN_KEEPALIVE int osd_memory_bytes() {
  return int(emscripten_get_heap_size());
}

EMSCRIPTEN_KEEPALIVE void osd_free(Conversion* c) {
  delete c->map;
  delete c->table;
  delete c->refiner;
  delete c;
}

}  // extern "C"
