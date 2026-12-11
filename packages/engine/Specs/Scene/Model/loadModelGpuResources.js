import { ModelGpuResources } from "../../../index.js";
import waitForLoaderProcess from "../../../../../Specs/waitForLoaderProcess.js";

/**
 * Loads a model source, constructs a {@link ModelGpuResources} from it,
 * unloads the source as the models do, and processes the GPU resources until
 * they're ready.
 *
 * @param {GltfSource} loader The model source.
 * @param {Scene} scene The scene whose frame state the GPU resources are processed with.
 * @param {object} [options] The options of the {@link ModelGpuResources}, such as <code>projectTo2D</code>, <code>enablePick</code>, <code>enableDebugWireframe</code>, and <code>classificationType</code>.
 * @returns {Promise<ModelGpuResources>} The GPU resources.
 */
async function loadModelGpuResources(loader, scene, options) {
  await loader.load();
  const gpuResources = new ModelGpuResources({
    ...options,
    modelSource: loader,
  });
  loader.unload();
  await waitForLoaderProcess(gpuResources, scene);
  return gpuResources;
}

export default loadModelGpuResources;
