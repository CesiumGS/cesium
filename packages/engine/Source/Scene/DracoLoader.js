// @ts-check

import { Queue, RuntimeError, defined } from "@cesium/core";
import FeatureDetection from "../Core/FeatureDetection.js";
import TaskProcessor from "../Core/TaskProcessor.js";

/** @import { TypedArray } from "@cesium/core"; */
/** @import { Gltf2 } from "@cesium/gltf"; */

/**
 * The parameters for decoding a Draco-compressed glTF buffer view.
 *
 * @typedef {object} DracoBufferViewDecodeParameters
 * @property {Uint8Array} array The typed array containing the buffer view data.
 * @property {Gltf2.BufferView} bufferView The glTF buffer view object.
 * @property {Object<string, number>} compressedAttributes The compressed attributes.
 * @property {boolean} dequantizeInShader Whether POSITION and NORMAL attributes should be dequantized on the GPU.
 * @property {string[]} attributesToSkipTransform The Draco attribute types to leave quantized when <code>dequantizeInShader</code> is <code>true</code>.
 * @ignore
 */

/**
 * The parameters for decoding a Draco-compressed point cloud.
 *
 * @typedef {object} DracoPointCloudDecodeParameters
 * @property {Uint8Array} buffer The Draco-compressed point cloud data.
 * @property {Object<string, number>} properties The Draco attribute IDs, by property name.
 * @property {boolean} dequantizeInShader Whether POSITION and NORMAL attributes should be dequantized on the GPU.
 * @private
 */

/**
 * The quantization of a decoded attribute whose values are still quantized.
 *
 * @typedef {object} DracoQuantization
 * @property {number} quantizationBits The number of bits per quantized component.
 * @property {number[]} [minValues] The minimum value of each component. Only defined when <code>octEncoded</code> is <code>false</code>.
 * @property {number} [range] The range of the quantized values. Only defined when <code>octEncoded</code> is <code>false</code>.
 * @property {boolean} octEncoded Whether the values are oct-encoded unit vectors.
 * @ignore
 */

/**
 * An attribute decoded from Draco-compressed data.
 *
 * @typedef {object} DracoDecodedAttribute
 * @property {TypedArray} array The decoded values.
 * @property {object} data The layout of the decoded values.
 * @property {number} data.componentsPerAttribute The number of components per value.
 * @property {number} data.componentDatatype The {@link ComponentDatatype} of the components.
 * @property {number} data.byteOffset The byte offset of the attribute in the Draco data.
 * @property {number} data.byteStride The number of bytes between consecutive values.
 * @property {boolean} data.normalized Whether integer components are normalized.
 * @property {DracoQuantization} [data.quantization] The quantization, if the values are still quantized.
 * @ignore
 */

/**
 * A mesh decoded from a Draco-compressed glTF buffer view.
 *
 * @typedef {object} DracoDecodedMesh
 * @property {object} indexArray The decoded indices.
 * @property {Uint16Array|Uint32Array} indexArray.typedArray The indices.
 * @property {number} indexArray.numberOfIndices The number of indices.
 * @property {Object<string, DracoDecodedAttribute>} attributeData The decoded attributes, by glTF attribute semantic.
 * @private
 */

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
   * @param {DracoPointCloudDecodeParameters} parameters The decode parameters.
   * @param {function(): boolean} [isCancelled] Returns <code>true</code> when the result is no longer needed. A queued decode that is cancelled before it starts is dropped, and its promise rejects.
   * @returns {Promise<Object<string, DracoDecodedAttribute>>} A promise that resolves to the decoded attributes, by property name.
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
   * @param {DracoBufferViewDecodeParameters} options The decode parameters.
   * @param {function(): boolean} [isCancelled] Returns <code>true</code> when the result is no longer needed. A queued decode that is cancelled before it starts is dropped, and its promise rejects.
   *
   * @returns {Promise<DracoDecodedMesh>} A promise that resolves to the decoded indices and attributes.
   * @ignore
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
 * @template T
 * @param {DracoBufferViewDecodeParameters|DracoPointCloudDecodeParameters} parameters The parameters to send to the decoder worker.
 * @param {Transferable[]} transferableObjects Objects to transfer to the worker.
 * @param {function(): boolean} [isCancelled] Returns <code>true</code> when the result is no longer needed.
 * @returns {Promise<T>} A promise that resolves to the decoded data.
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
