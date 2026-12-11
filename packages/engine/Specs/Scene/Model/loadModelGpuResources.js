import { ModelGpuResources } from "../../../index.js";
import waitForLoaderProcess from "../../../../../Specs/waitForLoaderProcess.js";

/**
 * Loads a model source, constructs a {@link ModelGpuResources} from it, and
 * processes it until it's ready.
 *
 * @param {GltfLoader} loader The model source.
 * @param {Scene} scene The scene whose frame state the GPU resources are processed with.
 * @param {object} [options] The options of the {@link ModelGpuResources}, such as <code>projectTo2D</code>, <code>enablePick</code>, <code>enableDebugWireframe</code>, and <code>classificationType</code>.
 * @returns {Promise<ModelGpuResources>} The GPU resources, which destroy the loader when destroyed.
 */
async function loadModelGpuResources(loader, scene, options) {
  await loader.load();
  const gpuResources = new ModelGpuResources({
    ...options,
    modelSource: loader,
  });
  await waitForLoaderProcess(gpuResources, scene);
  return gpuResources;
}

export default loadModelGpuResources;
