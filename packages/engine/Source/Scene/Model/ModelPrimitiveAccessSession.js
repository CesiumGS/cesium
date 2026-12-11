// @ts-check

import {
  AttributeCompression,
  AttributeType,
  Cartesian3,
  ComponentDatatype,
  DeveloperError,
  PrimitiveType,
  defined,
} from "@cesium/core";
import GeometryAttributeDescriptor from "../GeometryAttributeDescriptor.js";
import GeometryAttributeDomain from "../GeometryAttributeDomain.js";
import GeometryReader from "../GeometryReader.js";
import GeometryWriter from "../GeometryWriter.js";
import VertexAttributeSemantic from "../VertexAttributeSemantic.js";

/** @import { TypedArray } from "@cesium/core"; */
/** @import Buffer from "../../Renderer/Buffer.js"; */
/** @import ModelGpuResources from "./ModelGpuResources.js"; */
/** @import { Attribute, Primitive, Quantization } from "../ModelComponents.js"; */
/** @import { GeometryAccessOptions } from "../withGeometryAccessSession.js"; */
/** @import { GeometryAttributeReader, GeometryPrimitiveReader } from "../GeometryReadSession.js"; */
/** @import GeometryWriteSession, { GeometryAttributeWriter } from "../GeometryWriteSession.js"; */

/**
 * An attribute's components as laid out in its buffer, starting at its first
 * vertex. Values are undefined for attributes with a constant value instead
 * of a buffer.
 *
 * @typedef {object} AttributeValues
 * @property {TypedArray|undefined} values
 * @property {number} stride The distance between vertices, in components.
 * @property {Uint8Array} [bufferBytes] The bytes read back from the attribute's GPU buffer, which <code>values</code> is a view of. Undefined if <code>values</code> was staged from the CPU copy, or the attribute is constant.
 * @private
 */

/**
 * An attribute requested for the session, with its values read for the
 * session's lifetime.
 *
 * @typedef {object} RequestedAttribute
 * @property {GeometryAttributeDescriptor} descriptor
 * @property {Attribute} attribute
 * @property {AttributeValues} attributeValues
 * @private
 */

/**
 * Provides read and write access to the primitive's vertex attributes and
 * index data, decoding them as the GPU would. Only attributes stored without
 * an encoding can be written, currently.
 *
 * Only the requested attributes are read back (unless the attribute buffer is interleaved).
 * If multiple interleaved attributes are requested, they are read back together for efficiency.
 * Read sessions use an attribute's CPU copy if it has one. Write sessions use it only if the attribute
 * isn't interleaved, since writes are uploaded in the GPU buffer's layout. Indices are read only when
 * primitives (points, lines, triangles) are requested.
 *
 * @implements {GeometryWriteSession}
 * @private
 */
class ModelPrimitiveAccessSession {
  static #scratchCartesian3 = new Cartesian3();

  /** @type {RequestedAttribute[]} */
  #requestedAttributes;
  #vertexCount;
  #indexCount;
  #primitiveCount;
  #primitiveVertexCount;
  /** @type {GeometryPrimitiveReader | undefined} */
  #primitiveReader;
  #writable;
  /** @type {ModelGpuResources} */
  #gpuResources;
  /** @type {function(): void} */
  #onCommit;
  /** @type {Set<RequestedAttribute>} */
  #writtenAttributes = new Set();
  #destroyed = false;

  /**
   * Creates a reader for the primitive's geometry.
   *
   * @param {Primitive} primitive The primitive to read.
   * @param {ModelGpuResources} gpuResources The GPU resources holding the primitive's buffers and typed arrays.
   * @returns {GeometryReader} The reader.
   */
  static createGeometryReader(primitive, gpuResources) {
    return new GeometryReader({
      availableAttributes: primitive.attributes.map((attribute) =>
        ModelPrimitiveAccessSession.#getDescriptor(attribute, gpuResources),
      ),
      createReadSession: (options) =>
        new ModelPrimitiveAccessSession(primitive, gpuResources, options),
    });
  }

  /**
   * Creates a writer for the primitive's geometry. Only attributes stored
   * without an encoding, e.g. quantization or normalization, can be written.
   *
   * @param {Primitive} primitive The primitive to write.
   * @param {ModelGpuResources} gpuResources The GPU resources holding the primitive's buffers and typed arrays.
   * @param {function(): void} onCommit Called after a session's writes are applied.
   * @returns {GeometryWriter} The writer.
   */
  static createGeometryWriter(primitive, gpuResources, onCommit) {
    return new GeometryWriter({
      availableAttributes: primitive.attributes
        .filter((attribute) =>
          ModelPrimitiveAccessSession.#isWritable(attribute, gpuResources),
        )
        .map((attribute) =>
          ModelPrimitiveAccessSession.#getDescriptor(attribute, gpuResources),
        ),
      createWriteSession: (options) =>
        new ModelPrimitiveAccessSession(
          primitive,
          gpuResources,
          options,
          true,
          onCommit,
        ),
    });
  }

  /**
   * @param {Primitive} primitive The primitive whose geometry is being accessed.
   * @param {ModelGpuResources} gpuResources The GPU resources holding the primitive's buffers and typed arrays.
   * @param {Required<GeometryAccessOptions>} options The data to stage. All requested attributes must be available.
   * @param {boolean} [writable=false] Whether the session writes. Writable sessions stage copies of the attributes, so writes can be uploaded on commit.
   * @param {function(): void} [onCommit] Called after the session's writes are applied.
   */
  constructor(
    primitive,
    gpuResources,
    options,
    writable = false,
    onCommit = () => {},
  ) {
    this.#writable = writable;
    this.#gpuResources = gpuResources;
    this.#onCommit = onCommit;
    const attributes = primitive.attributes;
    const descriptors = attributes.map((attribute) =>
      ModelPrimitiveAccessSession.#getDescriptor(attribute, gpuResources),
    );

    const requested = options.attributes.map((requestedDescriptor) => {
      const index = descriptors.findIndex((descriptor) =>
        descriptor.equals(requestedDescriptor),
      );
      return { descriptor: descriptors[index], attribute: attributes[index] };
    });

    const attributeValues = ModelPrimitiveAccessSession.#readAttributeValues(
      requested.map(({ attribute }) => attribute),
      gpuResources,
      writable,
    );

    this.#requestedAttributes = requested.map(
      ({ descriptor, attribute }, i) => ({
        descriptor,
        attribute,
        attributeValues: attributeValues[i],
      }),
    );

    this.#vertexCount = attributes.length > 0 ? attributes[0].count : 0;

    this.#indexCount = primitive.indices?.count ?? this.#vertexCount;

    this.#primitiveCount = /** @type {any} */ (PrimitiveType).getPrimitiveCount(
      primitive.primitiveType,
      this.#indexCount,
    );

    this.#primitiveVertexCount = /** @type {any} */ (
      PrimitiveType
    ).getVerticesPerPrimitive(primitive.primitiveType);

    if (options.primitives) {
      this.#primitiveReader = /** @type {any} */ (
        PrimitiveType
      ).createPrimitiveReader(
        primitive.primitiveType,
        this.#indexCount,
        ModelPrimitiveAccessSession.#readIndices(primitive, gpuResources),
      );
    }
  }

  /**
   * @param {GeometryAttributeDomain} domain
   * @returns {number}
   *
   * @exception {DeveloperError} Edges are not supported for models.
   */
  elementCount(domain) {
    switch (domain) {
      case GeometryAttributeDomain.VERTEX:
        return this.#vertexCount;
      case GeometryAttributeDomain.CORNER:
        return this.#primitiveCount * this.#primitiveVertexCount;
      case GeometryAttributeDomain.FACE:
        return this.#primitiveCount;
      case GeometryAttributeDomain.EDGE:
        //>>includeStart('debug', pragmas.debug);
        throw new DeveloperError("Edges are not supported for models.");
      //>>includeEnd('debug');
      default:
        return 0;
    }
  }

  /**
   * @param {number} primitiveIndex
   * @returns {number}
   */
  primitiveVertexCount(primitiveIndex) {
    return this.#primitiveVertexCount;
  }

  /**
   * @param {GeometryAttributeDomain} [domain=GeometryAttributeDomain.VERTEX]
   * @returns {GeometryPrimitiveReader}
   *
   * @exception {DeveloperError} Only vertex indices are supported for models.
   */
  primitiveReader(domain = GeometryAttributeDomain.VERTEX) {
    //>>includeStart('debug', pragmas.debug);
    this.#checkNotDestroyed();
    if (!defined(this.#primitiveReader)) {
      throw new DeveloperError(
        "Primitives were not requested for this session.",
      );
    }
    if (domain !== GeometryAttributeDomain.VERTEX) {
      throw new DeveloperError("Only vertex indices are supported for models.");
    }
    //>>includeEnd('debug');

    return this.#primitiveReader;
  }

  /**
   * @param {GeometryAttributeDescriptor} descriptor
   * @returns {GeometryAttributeReader}
   */
  attributeReader(descriptor) {
    const requested = this.#getRequestedAttribute(descriptor);
    const { attribute, attributeValues } = requested;

    let reader = ModelPrimitiveAccessSession.#createDecodedReader(
      attribute,
      this.#gpuResources,
      attributeValues,
    );

    // RGB colors are described as RGBA (see #getDescriptor), so they read with an alpha of 1.
    if (
      requested.descriptor.componentCount === 4 &&
      ModelPrimitiveAccessSession.#getComponentCount(attribute.type) === 3
    ) {
      reader = ModelPrimitiveAccessSession.#createRgbaReader(reader);
    }

    return reader;
  }

  /**
   * @param {GeometryAttributeDescriptor} descriptor
   * @returns {GeometryAttributeWriter}
   */
  attributeWriter(descriptor) {
    const requested = this.#getRequestedAttribute(descriptor);
    const { attribute, attributeValues } = requested;

    //>>includeStart('debug', pragmas.debug);
    if (!this.#writable) {
      throw new DeveloperError("This session is read-only.");
    }
    //>>includeEnd('debug');

    this.#writtenAttributes.add(requested);

    return ModelPrimitiveAccessSession.#createRawWriter(
      attribute,
      attributeValues,
    );
  }

  commit() {
    const gpuResources = this.#gpuResources;
    const uploadedBuffers = new Set();
    for (const { attribute, attributeValues } of this.#writtenAttributes) {
      const { bufferBytes, values } = attributeValues;

      // Positions bound the primitive, e.g. for culling.
      // Note: currently, the min/max values of other attributes are not updated.
      // The same function could be used for other attributes, but in some cases it's not possible
      // to determine whether their min/max are in decoded or stored units: glTF stores them in stored
      // units for normalized attributes, but the loader decodes them for KHR_mesh_quantization.
      if (attribute.semantic === VertexAttributeSemantic.POSITION) {
        ModelPrimitiveAccessSession.#updatePositionMinMax(
          attribute,
          gpuResources,
          attributeValues,
        );
      }

      const buffer = gpuResources.getVertexBuffer(attribute);
      const cpuCopy = gpuResources.getTypedArray(attribute);

      // When defined, bufferBytes indicates that the attribute has been read back from the GPU.
      // So this check is for attributes that have _not_ been read-back, but rather written to directly via a copy of the CPU typed array.
      // We must update the GPU buffer with the CPU values, and replace the attribute's typed array with them.
      if (!defined(bufferBytes)) {
        const cpuValues = /** @type {any} */ (values);
        buffer?.copyFromArrayView(
          cpuValues,
          gpuResources.getVertexLayout(attribute).byteOffset,
        );
        gpuResources.setTypedArray(attribute, cpuValues);
        continue;
      }

      // Read-back attributes.
      // Staged from the GPU buffer, which may hold other attributes, so it's uploaded whole, once.
      if (!uploadedBuffers.has(buffer)) {
        /** @type {Buffer} */ (buffer).copyFromArrayView(bufferBytes);
        uploadedBuffers.add(buffer);
      }

      // Its CPU copy, if it has one (e.g. if it's interleaved), is updated too.
      if (defined(cpuCopy)) {
        ModelPrimitiveAccessSession.#packBufferValuesIntoTypedArray(
          attribute,
          gpuResources,
          cpuCopy,
          attributeValues,
        );
      }
    }

    this.#onCommit();
  }

  destroy() {
    this.#requestedAttributes = [];
    this.#primitiveReader = undefined;
    this.#writtenAttributes.clear();
    this.#destroyed = true;
  }

  /**
   * @param {AttributeType} attributeType
   * @returns {number}
   * @ignore
   */
  static #getComponentCount(attributeType) {
    return /** @type {any} */ (AttributeType).getNumberOfComponents(
      attributeType,
    );
  }

  #checkNotDestroyed() {
    if (this.#destroyed) {
      throw new DeveloperError("The session has ended.");
    }
  }

  /**
   * @param {GeometryAttributeDescriptor} descriptor
   * @returns {RequestedAttribute}
   */
  #getRequestedAttribute(descriptor) {
    const requested = this.#requestedAttributes.find((requested) =>
      requested.descriptor.equals(descriptor),
    );

    //>>includeStart('debug', pragmas.debug);
    this.#checkNotDestroyed();
    if (!defined(requested)) {
      throw new DeveloperError(
        `Attribute ${descriptor.name} was not requested for this session.`,
      );
    }
    //>>includeEnd('debug');

    return /** @type {RequestedAttribute} */ (requested);
  }

  /**
   * Determines if an attribute can be written: it's stored without an
   * encoding, e.g. quantization or normalization, and isn't constant.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @returns {boolean}
   * @ignore
   */
  static #isWritable(attribute, gpuResources) {
    return (
      !defined(gpuResources.getQuantization(attribute)) &&
      !attribute.normalized &&
      (defined(gpuResources.getVertexBuffer(attribute)) ||
        defined(gpuResources.getTypedArray(attribute)))
    );
  }

  /**
   * Gets the descriptor for a model attribute. Built-in attributes are named
   * by their semantic and set index, e.g. TEXCOORD_1, and custom attributes by
   * their glTF name, e.g. _TEMPERATURE.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @returns {GeometryAttributeDescriptor}
   * @ignore
   */
  static #getDescriptor(attribute, gpuResources) {
    const { semantic, setIndex } = attribute;
    let name = attribute.name;
    if (defined(semantic)) {
      name = defined(setIndex) ? `${semantic}_${setIndex}` : semantic;
    }

    // A Cesium-specific quirk: colors are always RGBA. RGB colors read with an alpha of 1.
    const type =
      semantic === VertexAttributeSemantic.COLOR
        ? AttributeType.VEC4
        : attribute.type;

    const componentDatatype =
      defined(gpuResources.getQuantization(attribute)) || attribute.normalized
        ? ComponentDatatype.FLOAT
        : attribute.componentDatatype;

    return new GeometryAttributeDescriptor({
      name,
      type,
      componentDatatype,
    });
  }

  /**
   * Gets how an attribute's components are laid out in its buffer, which
   * differs from how they decode when the attribute is quantized.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @returns {{componentDatatype: ComponentDatatype, componentCount: number, bytesPerComponent: number, byteOffset: number, byteStride: number}}
   * @ignore
   */
  static #getAttributeLayout(attribute, gpuResources) {
    const { componentDatatype, type } =
      gpuResources.getQuantization(attribute) ?? attribute;
    const componentCount = ModelPrimitiveAccessSession.#getComponentCount(type);

    const bytesPerComponent = /** @type {any} */ (
      ComponentDatatype
    ).getSizeInBytes(componentDatatype);

    const layout = gpuResources.getVertexLayout(attribute);
    const byteStride = layout.byteStride ?? componentCount * bytesPerComponent;

    return {
      componentDatatype,
      componentCount,
      bytesPerComponent,
      byteOffset: layout.byteOffset,
      byteStride,
    };
  }

  /**
   * Gets the values of each attribute, from its CPU copy if it can be used,
   * otherwise from its GPU buffer. If any attribute is read from a GPU
   * buffer, every attribute in that buffer is, so that each buffer is staged,
   * and uploaded, in one piece.
   *
   * @param {Attribute[]} attributes
   * @param {ModelGpuResources} gpuResources
   * @param {boolean} writable
   * @returns {AttributeValues[]}
   * @ignore
   */
  static #readAttributeValues(attributes, gpuResources, writable) {
    const readBackBuffers = new Set(
      attributes
        .filter(
          (attribute) =>
            defined(gpuResources.getVertexBuffer(attribute)) &&
            !ModelPrimitiveAccessSession.#canUseCpuCopy(
              attribute,
              gpuResources,
              writable,
            ),
        )
        .map((attribute) => gpuResources.getVertexBuffer(attribute)),
    );

    /** @type {Map<Buffer, Uint8Array>} */
    const readBackBytes = new Map();

    return attributes.map((attribute) => {
      const buffer = gpuResources.getVertexBuffer(attribute);
      if (readBackBuffers.has(buffer)) {
        return ModelPrimitiveAccessSession.#readGpuValues(
          attribute,
          gpuResources,
          /** @type {Buffer} */ (buffer),
          readBackBytes,
        );
      }

      const cpuCopy = gpuResources.getTypedArray(attribute);
      if (defined(cpuCopy)) {
        return ModelPrimitiveAccessSession.#readCpuValues(
          attribute,
          gpuResources,
          cpuCopy,
          writable,
        );
      }

      // Attributes without a buffer or CPU copy have a constant value, e.g. a
      // glTF accessor without a bufferView, whose values are all zero.
      return { values: undefined, stride: 0 };
    });
  }

  /**
   * Determines if an attribute's values can be staged from its CPU copy.
   * Write sessions can't use the CPU copy of an interleaved attribute, since
   * the CPU copy is de-interleaved and writes are uploaded in the GPU
   * buffer's layout.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {boolean} writable
   * @returns {boolean}
   * @ignore
   */
  static #canUseCpuCopy(attribute, gpuResources, writable) {
    if (!defined(gpuResources.getTypedArray(attribute))) {
      return false;
    }

    const { componentCount, bytesPerComponent, byteStride } =
      ModelPrimitiveAccessSession.#getAttributeLayout(attribute, gpuResources);
    const interleaved = byteStride !== componentCount * bytesPerComponent;

    return !(writable && interleaved);
  }

  /**
   * Gets an attribute's values from its CPU copy. Writable sessions get a
   * copy, so writes aren't applied until they're committed.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {TypedArray} cpuCopy The attribute's values retained in memory.
   * @param {boolean} writable
   * @returns {AttributeValues}
   * @ignore
   */
  static #readCpuValues(attribute, gpuResources, cpuCopy, writable) {
    const { componentCount } = ModelPrimitiveAccessSession.#getAttributeLayout(
      attribute,
      gpuResources,
    );

    return {
      values: writable ? cpuCopy.slice() : cpuCopy,
      stride: componentCount,
    };
  }

  /**
   * Gets an attribute's values from its GPU buffer, reading back each buffer
   * once, even if several attributes are interleaved in it.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {Buffer} buffer The attribute's vertex buffer.
   * @param {Map<Buffer, Uint8Array>} readBackBytes The bytes of the buffers read back so far.
   * @returns {AttributeValues}
   * @ignore
   */
  static #readGpuValues(attribute, gpuResources, buffer, readBackBytes) {
    const { componentDatatype, bytesPerComponent, byteOffset, byteStride } =
      ModelPrimitiveAccessSession.#getAttributeLayout(attribute, gpuResources);

    let bytes = readBackBytes.get(buffer);
    if (!defined(bytes)) {
      bytes = new Uint8Array(/** @type {any} */ (buffer).sizeInBytes);
      buffer.getBufferData(bytes);
      readBackBytes.set(buffer, bytes);
    }

    // WebGL requires attribute offsets and strides to be multiples of the
    // component size, so the attribute can be viewed in place.
    const values = /** @type {any} */ (ComponentDatatype).createArrayBufferView(
      componentDatatype,
      bytes.buffer,
      byteOffset,
      Math.floor((bytes.byteLength - byteOffset) / bytesPerComponent),
    );

    return {
      values,
      stride: byteStride / bytesPerComponent,
      bufferBytes: bytes,
    };
  }

  /**
   * Sets a position attribute's min and max to the bounds of its staged
   * values, decoded.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {AttributeValues} attributeValues
   * @ignore
   */
  static #updatePositionMinMax(attribute, gpuResources, attributeValues) {
    const read = ModelPrimitiveAccessSession.#createDecodedReader(
      attribute,
      gpuResources,
      attributeValues,
    );
    const min = Cartesian3.fromElements(Infinity, Infinity, Infinity);
    const max = Cartesian3.fromElements(-Infinity, -Infinity, -Infinity);
    const position = new Cartesian3();
    const values = new Array(3);

    for (let i = 0; i < attribute.count; ++i) {
      read(i, values);
      Cartesian3.fromArray(values, 0, position);
      Cartesian3.minimumByComponent(min, position, min);
      Cartesian3.maximumByComponent(max, position, max);
    }

    attribute.min = min;
    attribute.max = max;
  }

  /**
   * Packs an attribute's values, as staged from its GPU buffer where they may
   * be interleaved with other attributes, into its CPU typed array.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {TypedArray} cpuCopy The attribute's values retained in memory.
   * @param {AttributeValues} attributeValues
   * @ignore
   */
  static #packBufferValuesIntoTypedArray(
    attribute,
    gpuResources,
    cpuCopy,
    attributeValues,
  ) {
    const { values, stride } = attributeValues;
    const valuesArray = /** @type {TypedArray} */ (values);
    const { componentCount } = ModelPrimitiveAccessSession.#getAttributeLayout(
      attribute,
      gpuResources,
    );

    for (let i = 0; i < attribute.count; ++i) {
      for (let c = 0; c < componentCount; ++c) {
        cpuCopy[i * componentCount + c] = valuesArray[i * stride + c];
      }
    }
  }

  /**
   * Creates a reader that decodes the attribute's components into
   * ready-to-use values, picking one specialized reader for how the attribute
   * is stored.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {AttributeValues} attributeValues
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createDecodedReader(attribute, gpuResources, attributeValues) {
    if (!defined(attributeValues.values)) {
      return ModelPrimitiveAccessSession.#createConstantReader(attribute);
    }

    const quantization = gpuResources.getQuantization(attribute);
    if (quantization?.octEncoded) {
      return ModelPrimitiveAccessSession.#createOctDecodedReader(
        attribute,
        gpuResources,
        quantization,
        attributeValues,
      );
    }

    if (defined(quantization)) {
      return ModelPrimitiveAccessSession.#createDequantizedReader(
        attribute,
        gpuResources,
        quantization,
        attributeValues,
      );
    }

    if (attribute.normalized) {
      return ModelPrimitiveAccessSession.#createNormalizedReader(
        attribute,
        gpuResources,
        attributeValues,
      );
    }

    return ModelPrimitiveAccessSession.#createRawReader(
      attribute,
      attributeValues,
    );
  }

  /**
   * Wraps a reader of RGB colors to read RGBA, with an alpha of 1.
   *
   * @param {GeometryAttributeReader} rgbReader
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createRgbaReader(rgbReader) {
    return (vertexIndex, result, offset = 0) => {
      rgbReader(vertexIndex, result, offset);
      result[offset + 3] = 1.0;
      return result;
    };
  }

  /**
   * Reads values that are stored ready to use, such as floats.
   *
   * @param {Attribute} attribute
   * @param {AttributeValues} attributeValues
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createRawReader(attribute, attributeValues) {
    const { values, stride } = attributeValues;
    const valuesArray = /** @type {TypedArray} */ (values);
    const componentCount = ModelPrimitiveAccessSession.#getComponentCount(
      attribute.type,
    );

    return (vertexIndex, result, offset = 0) => {
      const base = vertexIndex * stride;
      for (let i = 0; i < componentCount; ++i) {
        result[offset + i] = valuesArray[base + i];
      }
      return result;
    };
  }

  /**
   * Writes values that are stored ready to use.
   *
   * @param {Attribute} attribute
   * @param {AttributeValues} attributeValues
   * @returns {GeometryAttributeWriter}
   * @ignore
   */
  static #createRawWriter(attribute, attributeValues) {
    const { values, stride } = attributeValues;
    const valuesArray = /** @type {TypedArray} */ (values);
    const componentCount = ModelPrimitiveAccessSession.#getComponentCount(
      attribute.type,
    );

    return (vertexIndex, source, offset = 0) => {
      const base = vertexIndex * stride;
      for (let i = 0; i < componentCount; ++i) {
        valuesArray[base + i] = source[offset + i];
      }
    };
  }

  /**
   * Reads integers that the GPU normalizes to [0, 1] or [-1, 1].
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {AttributeValues} attributeValues
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createNormalizedReader(attribute, gpuResources, attributeValues) {
    const { values, stride } = attributeValues;
    const valuesArray = /** @type {TypedArray} */ (values);
    const componentCount = ModelPrimitiveAccessSession.#getComponentCount(
      attribute.type,
    );
    const { scale, min } = ModelPrimitiveAccessSession.#getNormalization(
      attribute,
      gpuResources,
    );

    return (vertexIndex, result, offset = 0) => {
      const base = vertexIndex * stride;
      for (let i = 0; i < componentCount; ++i) {
        result[offset + i] = Math.max(valuesArray[base + i] * scale, min);
      }
      return result;
    };
  }

  /**
   * Reads quantized values, scaling and offsetting them back to their original range.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {Quantization} quantization
   * @param {AttributeValues} attributeValues
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createDequantizedReader(
    attribute,
    gpuResources,
    quantization,
    attributeValues,
  ) {
    const { values, stride } = attributeValues;
    const valuesArray = /** @type {TypedArray} */ (values);
    const componentCount = ModelPrimitiveAccessSession.#getComponentCount(
      attribute.type,
    );
    const { scale, min } = ModelPrimitiveAccessSession.#getNormalization(
      attribute,
      gpuResources,
    );

    const stepSizes = ModelPrimitiveAccessSession.#pack(
      quantization.quantizedVolumeStepSize,
      attribute.type,
    );
    const offsets = ModelPrimitiveAccessSession.#pack(
      quantization.quantizedVolumeOffset,
      attribute.type,
    );

    return (vertexIndex, result, offset = 0) => {
      const base = vertexIndex * stride;
      for (let i = 0; i < componentCount; ++i) {
        const value = Math.max(valuesArray[base + i] * scale, min);
        result[offset + i] = value * stepSizes[i] + offsets[i];
      }
      return result;
    };
  }

  /**
   * Reads unit vectors, such as normals, stored as two oct-encoded components.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @param {Quantization} quantization
   * @param {AttributeValues} attributeValues
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createOctDecodedReader(
    attribute,
    gpuResources,
    quantization,
    attributeValues,
  ) {
    const { values, stride } = attributeValues;
    const valuesArray = /** @type {TypedArray} */ (values);
    const { scale, min } = ModelPrimitiveAccessSession.#getNormalization(
      attribute,
      gpuResources,
    );

    const range = /** @type {number} */ (quantization.normalizationRange);
    const zxy = quantization.octEncodedZXY;
    const decoded = ModelPrimitiveAccessSession.#scratchCartesian3;

    return (vertexIndex, result, offset = 0) => {
      const base = vertexIndex * stride;
      AttributeCompression.octDecodeInRange(
        Math.max(valuesArray[base] * scale, min),
        Math.max(valuesArray[base + 1] * scale, min),
        range,
        decoded,
      );

      // Draco stores oct-encoded vectors as ZXY; this matches the shader's swizzle.
      if (zxy) {
        result[offset] = decoded.z;
        result[offset + 1] = decoded.x;
        result[offset + 2] = decoded.y;
      } else {
        result[offset] = decoded.x;
        result[offset + 1] = decoded.y;
        result[offset + 2] = decoded.z;
      }
      return result;
    };
  }

  /**
   * Reads an attribute that has no buffer, so every vertex has the same value.
   *
   * @param {Attribute} attribute
   * @returns {GeometryAttributeReader}
   * @ignore
   */
  static #createConstantReader(attribute) {
    const values = ModelPrimitiveAccessSession.#pack(
      attribute.constant,
      attribute.type,
    );

    return (vertexIndex, result, offset = 0) => {
      for (let i = 0; i < values.length; ++i) {
        result[offset + i] = values[i];
      }
      return result;
    };
  }

  /**
   * Flattens a number or math type, such as a {@link Cartesian3}, into an array.
   *
   * @param {any} value
   * @param {AttributeType} attributeType The type of the value.
   * @returns {number[]}
   * @ignore
   */
  static #pack(value, attributeType) {
    if (typeof value === "number") {
      return [value];
    }

    const MathType = /** @type {any} */ (AttributeType).getMathType(
      attributeType,
    );

    return MathType.pack(value, []);
  }

  /**
   * Gets how the GPU normalizes the attribute's stored integers: multiplying
   * by a scale, then clamping at -1. Leaves values unchanged if the attribute
   * isn't normalized, since quantized values must not be clamped.
   *
   * @param {Attribute} attribute
   * @param {ModelGpuResources} gpuResources
   * @returns {{scale: number, min: number}}
   * @ignore
   */
  static #getNormalization(attribute, gpuResources) {
    if (!attribute.normalized) {
      return { scale: 1.0, min: -Infinity };
    }

    const { componentDatatype } =
      ModelPrimitiveAccessSession.#getAttributeLayout(attribute, gpuResources);

    const divisor = /** @type {any} */ (
      ComponentDatatype
    ).getNormalizationDivisor(componentDatatype);

    return { scale: 1.0 / divisor, min: -1.0 };
  }

  /**
   * Reads the indices, or returns undefined if the primitive isn't indexed.
   *
   * @param {Primitive} primitive
   * @param {ModelGpuResources} gpuResources
   * @returns {Uint8Array|Uint16Array|Uint32Array|undefined}
   * @ignore
   */
  static #readIndices(primitive, gpuResources) {
    const indices = primitive.indices;
    if (!defined(indices)) {
      return undefined;
    }

    const indicesTypedArray = gpuResources.getTypedArray(indices);
    if (defined(indicesTypedArray)) {
      return /** @type {Uint8Array|Uint16Array|Uint32Array} */ (
        indicesTypedArray
      );
    }

    // IndexDatatype values are the same WebGL constants as their ComponentDatatype counterparts.
    const typedArray = /** @type {any} */ (ComponentDatatype).createTypedArray(
      gpuResources.getIndexDatatype(indices),
      indices.count,
    );

    /** @type {Buffer} */ (gpuResources.getIndexBuffer(indices)).getBufferData(
      typedArray,
    );
    return typedArray;
  }
}

export default ModelPrimitiveAccessSession;
