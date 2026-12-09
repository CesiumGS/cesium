import { Queue, RuntimeError, defined } from "@cesium/core";
import FeatureDetection from "../Core/FeatureDetection.js";
import TaskProcessor from "../Core/TaskProcessor.js";

/**
 * @private
 */
class DracoLoader {
  static _getDecoderTaskProcessor() {
    if (!defined(DracoLoader._decoderTaskProcessor)) {
      const processor = new TaskProcessor(
        "decodeDraco",
        DracoLoader._maxDecodingConcurrency,
      );
      initializeDecoder(processor);
      DracoLoader._decoderTaskProcessor = processor;
    }

    return DracoLoader._decoderTaskProcessor;
  }

  /**
   * Decodes a compressed point cloud. A decode that can't start right away waits in a queue,
   * and queued decodes start in order as decoder workers become available.
   * @private
   *
   * @param {object} parameters The decode parameters.
   * @param {function(): boolean} [isCancelled] Returns <code>true</code> when the result is no longer needed. A queued decode that is cancelled before it starts is dropped, and its promise rejects.
   * @returns {Promise} A promise that resolves to the decoded point cloud.
   *
   * @exception {RuntimeError} Draco decoder could not be initialized.
   */
  static decodePointCloud(parameters, isCancelled) {
    return queueDecode(parameters, [parameters.buffer.buffer], isCancelled);
  }

  /**
   * Decodes a buffer view. A decode that can't start right away waits in a queue,
   * and queued decodes start in order as decoder workers become available.
   *
   * @param {object} options Object with the following properties:
   * @param {Uint8Array} options.array The typed array containing the buffer view data.
   * @param {object} options.bufferView The glTF buffer view object.
   * @param {Object<string, number>} options.compressedAttributes The compressed attributes.
   * @param {boolean} options.dequantizeInShader Whether POSITION and NORMAL attributes should be dequantized on the GPU.
   * @param {function(): boolean} [isCancelled] Returns <code>true</code> when the result is no longer needed. A queued decode that is cancelled before it starts is dropped, and its promise rejects.
   *
   * @returns {Promise} A promise that resolves to the decoded indices and attributes.
   * @private
   *
   * @exception {RuntimeError} Draco decoder could not be initialized.
   */
  static decodeBufferView(options, isCancelled) {
    return queueDecode(options, [options.array.buffer], isCancelled);
  }
}

/**
 * Initializes the Draco decoder in the worker, then starts any queued decodes,
 * or rejects them if initialization failed.
 *
 * @param {TaskProcessor} processor The decoder task processor.
 * @private
 */
async function initializeDecoder(processor) {
  try {
    const result = await processor.initWebAssemblyModule({
      wasmBinaryFile: "ThirdParty/draco_decoder.wasm",
    });
    if (result) {
      DracoLoader._taskProcessorReady = true;
    } else {
      DracoLoader._error = new RuntimeError(
        "Draco decoder could not be initialized.",
      );
    }
  } catch (error) {
    DracoLoader._error = error;
  } finally {
    startQueuedDecodes();
  }
}

/**
 * Adds a decode to the queue and starts it if a decoder worker is available.
 *
 * @param {object} parameters The parameters to send to the decoder worker.
 * @param {Transferable[]} transferableObjects Objects to transfer to the worker.
 * @param {function(): boolean} [isCancelled] Returns <code>true</code> when the result is no longer needed.
 * @returns {Promise} A promise that resolves to the decoded data.
 * @private
 */
function queueDecode(parameters, transferableObjects, isCancelled) {
  DracoLoader._getDecoderTaskProcessor();
  if (defined(DracoLoader._error)) {
    return Promise.reject(DracoLoader._error);
  }

  return new Promise(function (resolve, reject) {
    DracoLoader._decodeQueue.enqueue({
      parameters: parameters,
      transferableObjects: transferableObjects,
      isCancelled: isCancelled,
      resolve: resolve,
      reject: reject,
    });
    startQueuedDecodes();
  });
}

/**
 * Starts queued decodes in order until all decoder workers are busy. Rejects all
 * queued decodes if the decoder failed to initialize, and does nothing until it
 * is ready.
 *
 * @private
 */
function startQueuedDecodes() {
  const queue = DracoLoader._decodeQueue;
  const error = DracoLoader._error;
  if (defined(error)) {
    while (queue.length > 0) {
      queue.dequeue().reject(error);
    }
    return;
  }

  if (!DracoLoader._taskProcessorReady) {
    return;
  }

  const decoderTaskProcessor = DracoLoader._decoderTaskProcessor;
  while (queue.length > 0) {
    const decode = queue.peek();
    if (defined(decode.isCancelled) && decode.isCancelled()) {
      queue.dequeue();
      decode.reject(new RuntimeError("Draco decode was cancelled."));
      continue;
    }

    const promise = decoderTaskProcessor.scheduleTask(
      decode.parameters,
      decode.transferableObjects,
    );
    if (!defined(promise)) {
      // All decoder workers are busy
      return;
    }

    queue.dequeue();
    promise.then(decode.resolve, decode.reject).then(startQueuedDecodes);
  }
}

// Maximum concurrency to use when decoding draco models
DracoLoader._maxDecodingConcurrency = Math.max(
  FeatureDetection.hardwareConcurrency - 1,
  1,
);

// Exposed for testing purposes
DracoLoader._decoderTaskProcessor = undefined;
DracoLoader._taskProcessorReady = false;
DracoLoader._error = undefined;
DracoLoader._decodeQueue = new Queue();

export default DracoLoader;
