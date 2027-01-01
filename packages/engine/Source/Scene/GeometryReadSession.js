// @ts-check

import { DeveloperError } from "@cesium/core";
/** @import { TypedArray } from "@cesium/core"; */
/** @import GeometryAttributeDescriptor from "./GeometryAttributeDescriptor.js"; */
/** @import GeometryAttributeDomain from "./GeometryAttributeDomain.js"; */

/**
 * Reads one element's value of an attribute. Get one from
 * {@link GeometryReadSession#attributeReader}.
 *
 * @callback GeometryAttributeReader
 * @param {number} index The index of the element to read, in the attribute's domain.
 * @param {number[]|TypedArray} result The array to write the attribute's {@link GeometryAttributeDescriptor#componentCount} values into.
 * @param {number} [offset=0] The index in <code>result</code> at which to write the first value.
 * @returns {number[]|TypedArray} The result array.
 */

/**
 * Reads one primitive's element indices in the domain the reader was created
 * for. Get one from {@link GeometryReadSession#primitiveReader}.
 *
 * @callback GeometryPrimitiveReader
 * @param {number} primitiveIndex The index of the primitive to read.
 * @param {number[]|TypedArray} result The array to write the primitive's {@link GeometryReadSession#primitiveVertexCount} indices into.
 * @param {number} [offset=0] The index in <code>result</code> at which to write the first index.
 * @returns {number[]|TypedArray} The result array.
 */

/**
 * Read access to a geometry's vertices and primitives, staged by
 * {@link GeometryReader#withReadSession} and valid only until that callback
 * returns.
 * <p>
 * A primitive is a point, line, or polygon made of 1, 2, or more vertices.
 * </p>
 * <p>
 * Attribute values are returned ready to use, regardless of how the geometry
 * stores them (e.g. compressed, encoded, etc). They're in the geometry's local space
 * and rest pose, and don't include node or instance transforms, skinning, morph targets,
 * or shader displacement.
 * </p>
 *
 * @interface
 *
 * @see GeometryReader
 */
class GeometryReadSession {
  constructor() {
    //>>includeStart('debug', pragmas.debug);
    throw new DeveloperError(
      "This type should not be instantiated directly. Instead, use GeometryReader#withReadSession.",
    );
    //>>includeEnd('debug');
  }

  /**
   * Gets the number of elements in a domain, e.g. the number of vertices for
   * {@link GeometryAttributeDomain.VERTEX}, or the number of primitives for
   * {@link GeometryAttributeDomain.FACE}.
   *
   * @param {GeometryAttributeDomain} domain The domain.
   * @returns {number} The number of elements.
   */
  elementCount(domain) {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Gets the number of vertices in a primitive: 1 for points, 2 for lines,
   * and 3 or more for polygons.
   *
   * @param {number} primitiveIndex The index of the primitive.
   * @returns {number} The number of vertices in the primitive.
   */
  primitiveVertexCount(primitiveIndex) {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Gets a function that reads a primitive's element indices in a domain, one
   * per vertex of the primitive: the <code>i</code>th index is the primitive's
   * <code>i</code>th vertex, the corner at that vertex, or the edge from that
   * vertex to the next.
   * <p>
   * The indices this reader writes may be used directly with an
   * {@link GeometryReadSession#attributeReader} for an attribute in the same
   * {@link GeometryAttributeDescriptor#domain}. Face attributes are indexed by
   * the primitive index itself.
   * </p>
   *
   * @param {GeometryAttributeDomain} [domain=GeometryAttributeDomain.VERTEX] The domain of the indices to read. Can't be {@link GeometryAttributeDomain.FACE}.
   * @returns {GeometryPrimitiveReader} The primitive reader.
   *
   * @exception {DeveloperError} Primitives were not requested for this session.
   * @exception {DeveloperError} The domain is not supported by this session.
   */
  primitiveReader(domain) {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Gets a function that reads an attribute's value, one element at a time.
   * The reader accepts an element index, e.g. a face index or vertex index,
   * depending on the attribute's {@link GeometryAttributeDescriptor#domain}.
   *
   * Not all domains are guaranteed to be supported by the session. For instance, glTF-backed readers
   * only support vertex attributes.
   *
   * @param {GeometryAttributeDescriptor} descriptor The attribute to read. Must be one of the attributes requested for this session.
   * @returns {GeometryAttributeReader} The attribute reader.
   *
   * @exception {DeveloperError} The attribute was not requested for this session.
   */
  attributeReader(descriptor) {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Frees the session's staged data. Called by
   * {@link GeometryReader#withReadSession} when the session ends.
   */
  destroy() {
    DeveloperError.throwInstantiationError();
  }
}

export default GeometryReadSession;
