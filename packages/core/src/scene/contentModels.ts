/**
 * The engine's model placer (CS-556): what the content-source seam's model
 * sink (`ContentSinks.models`, source/models.ts) calls to upload a decoded
 * glTF asset into a content's world and place it through the content's draw
 * sink. The upload is `uploadModel`'s, as `Engine.uploadModel` makes it; the
 * draws are the content's, so they take its feature and instance IDs, its
 * items and its edits.
 */
import type { ModelPlacer, PlacedModel } from "../source/models.ts";
import { contentAnchor } from "./earthAnchor.ts";
import { placeModelThrough, uploadModel, type ModelHost } from "./gltfModel.ts";
import type { World } from "./World.ts";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** The placer for an engine whose ground clamping is `host`'s. */
export function contentModelPlacer(host: ModelHost): ModelPlacer {
  return {
    place(contentWorld, draws, batch): PlacedModel {
      // Only the engine's worlds hold content (`World.add` is what places
      // it), so the world a content draws in is a `World`.
      const world = contentWorld as unknown as World;
      const model = uploadModel(host, world, batch.asset, {
        ...(batch.axes !== undefined ? { axes: batch.axes } : {}),
        ...(batch.colorTransfer !== undefined
          ? { colorTransfer: batch.colorTransfer }
          : {}),
      });
      let placement;
      try {
        placement = placeModelThrough(model, draws, {
          key: batch.key,
          matrix: batch.matrix ?? IDENTITY,
          anchor: contentAnchor(world, undefined, "ModelSink.put"),
        });
      } finally {
        // The placement holds it from here: freed once removed (or now, if
        // placing failed).
        model.release();
      }
      return {
        bytes: model.bytes,
        remove: () => placement.remove(),
      };
    },
  };
}
