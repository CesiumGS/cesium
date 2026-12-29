import createTaskProcessorWorker from "./createTaskProcessorWorker.js";
import decodeMVT from "../Scene/decodeMVT.js";
import buildVectorTileBuffers from "../Scene/buildVectorTileBuffers.js";

function decodeAndBuildMVT(
  { arrayBuffer, tileCoordinates, featureIdProperty },
  transferableObjects,
) {
  const tile = buildVectorTileBuffers(decodeMVT(arrayBuffer), tileCoordinates, {
    featureIdProperty,
  });
  for (const { packed } of tile.collections) {
    transferableObjects.push(...packed.transfer);
  }
  return tile;
}

export default createTaskProcessorWorker(decodeAndBuildMVT);
