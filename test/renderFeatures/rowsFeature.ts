// A render feature written as a module from outside the engine (CS-848):
// it draws its custom rows, one square per row at the row's position, in
// the translucent slot, so the translucent passes draw them depth-tested
// against the opaque surfaces. It knows the engine by the public entry's
// types only, and the seams' bypass tests scan it (test/seams.test.ts,
// "render features from outside the engine").
import {
  MaterialFlags,
  type CustomRows,
  type DrawHandle,
  type RenderFeature,
} from "../../packages/core/src/index.ts";

/** What the test reads of it: its material and its draws, as it made them. */
export interface RowsState {
  material: number;
  draws: DrawHandle[];
  /** How many times its rows were synced. */
  syncs: number;
}

/** Its rows' columns: x, y and z, Earth-fixed, m. */
export const ROWS_COLUMNS = ["x", "y", "z"] as const;

export function rowsFeature(state: RowsState, id = "test:rows"): RenderFeature {
  return {
    id,
    renderer: "webgpu",
    declares: { ids: "none", rays: "skipped", shadows: "none" },
    create({ draws, materials }) {
      const mesh = draws.addMesh({
        positions: new Float32Array([
          -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
        ]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      });
      const material = materials.add({
        baseColor: [1, 0.5, 0.2, 0.5],
        flags: MaterialFlags.alphaBlend | MaterialFlags.blendedOnly,
      });
      state.material = material;
      const clear = () => {
        for (const draw of state.draws) {
          draws.removeDraw(draw);
        }
        state.draws = [];
      };
      return {
        sync(rows: readonly CustomRows[]) {
          state.syncs++;
          clear();
          for (const batch of rows) {
            const [x, y, z] = ROWS_COLUMNS.map(
              (name) => batch.columns[name] as Float64Array,
            );
            for (let i = 0; i < batch.count; i++) {
              state.draws.push(
                draws.addDraw({
                  mesh,
                  material,
                  origin: new Float64Array([x![i]!, y![i]!, z![i]!]),
                  name: "row",
                }),
              );
            }
          }
        },
        register(slots) {
          if (state.draws.length > 0) {
            slots.add({
              slot: "translucent",
              name: "rows",
              reads: ["depth"],
              writes: ["color"],
              draws: state.draws,
            });
          }
        },
        dispose() {
          clear();
          draws.removeMesh(mesh);
          materials.remove(material);
        },
      };
    },
  };
}
