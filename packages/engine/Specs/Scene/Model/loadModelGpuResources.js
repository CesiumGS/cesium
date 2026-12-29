import { ModelGpuResources } from "../../../index.js";
import waitForLoaderProcess from "../../../../../Specs/waitForLoaderProcess.js";

/**
 * Loads a model source, processes it until it's ready, and returns the
 * {@link ModelGpuResources} constructed from it.
 *
 * @param {GltfLoader} loader The model source.
 * @param {Scene} scene The scene whose frame state the loader is processed with.
 * @returns {Promise<ModelGpuResources>} The GPU resources.
 */
async function loadModelGpuResources(loader, scene) {
  await loader.load();
  await waitForLoaderProcess(loader, scene);
  return new ModelGpuResources({ modelSource: loader });
}

export default loadModelGpuResources;
