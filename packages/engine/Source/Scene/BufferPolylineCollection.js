// @ts-check

import { assert, DeveloperError, Frozen, defined } from "@cesium/core";
import BufferPrimitiveCollection from "./BufferPrimitiveCollection.js";
import BufferPolyline from "./BufferPolyline.js";
import renderPolylines from "./renderBufferPolylineCollection.js";
import BufferPolylineMaterial from "./BufferPolylineMaterial.js";

/** @import { Intersection, TypedArray } from "@cesium/core"; */
/** @import FrameState from "./FrameState.js" */
/** @import { BufferPrimitiveOptions, BufferPrimitiveCollectionOptions, PackedBufferPrimitiveCollection } from "./BufferPrimitiveCollection.js"; */

const { DirtyFlags } = BufferPrimitiveCollection;

const polylineScratch = new BufferPolyline();

/**
 * @typedef {object} BufferPolylineOptions
 * @property {BufferPolylineMaterial} [material=BufferPolylineMaterial.DEFAULT_MATERIAL]
 * @property {TypedArray} [positions]
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */

/**
 * @typedef {object} BufferPolylineCollectionOptions
 * @property {"pixels"|"meters"} [options.widthUnits="pixels"] Unit of polyline widths in this collection:
 *   <code>"pixels"</code> on the screen, or <code>"meters"</code> in world space. A clamped
 *   {@link HeightReference} measures those meters on the ellipsoid surface, so elevation and terrain
 *   slope stretch the drawn width. Widths in meters have an upper limit to reduce discontinuities
 *   across tile seams.
 */

/**
 * Collection of polylines held in ArrayBuffer storage for performance and memory optimization.
 *
 * <p>Default buffer memory allocation is arbitrary, and collections cannot be resized,
 * so specific per-buffer capacities should be provided in the collection
 * constructor when available.</p>
 *
 * @example
 * const collection = new BufferPolylineCollection({
 *   primitiveCountMax: 1024,
 *   vertexCountMax: 4096,
 * });
 *
 * const polyline = new BufferPolyline();
 * const material = new BufferPolylineMaterial({color: Color.WHITE});
 *
 * // Create a new polyline, temporarily bound to 'polyline' local variable.
 * collection.add({
 *   positions: new Float64Array([ ... ]),
 *   material,
 * }, polyline);
 *
 * // Iterate over all polylines in collection, temporarily binding 'polyline'
 * // local variable to each, and updating polyline material.
 * for (let i = 0; i < collection.primitiveCount; i++) {
 *   collection.get(i, polyline);
 *   polyline.setMaterial(material);
 * }
 *
 * @see BufferPolyline
 * @see BufferPolylineMaterial
 * @see BufferPrimitiveCollection
 * @extends BufferPrimitiveCollection<BufferPolyline>
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
class BufferPolylineCollection extends BufferPrimitiveCollection {
  /**
   * @param {Intersection<BufferPrimitiveCollectionOptions, BufferPolylineCollectionOptions>} [options]
   * @param {PackedBufferPrimitiveCollection} [packed] Internal use only.
   */
  constructor(options = Frozen.EMPTY_OBJECT, packed) {
    super(options, packed);

    const widthUnits = options.widthUnits ?? "pixels";

    //>>includeStart('debug', pragmas.debug);
    if (widthUnits !== "pixels" && widthUnits !== "meters") {
      throw new DeveloperError(
        'options.widthUnits must be "pixels" or "meters".',
      );
    }
    //>>includeEnd('debug');

    /**
     * @type {"pixels"|"meters"}
     * @private
     */
    this._widthUnits = widthUnits;
  }

  /**
   * Unit of polyline widths in this collection: <code>"pixels"</code> on the screen, or
   * <code>"meters"</code> in world space, measured on the ellipsoid surface when clamped.
   *
   * @type {"pixels"|"meters"}
   * @readonly
   */
  get widthUnits() {
    return this._widthUnits;
  }

  /////////////////////////////////////////////////////////////////////////////
  // PACKING

  /**
   * @param {PackedBufferPrimitiveCollection} packed
   * @returns {BufferPolylineCollection}
   */
  static unpack(packed) {
    return new BufferPolylineCollection(
      { ...packed.constructorOptions },
      packed,
    );
  }

  _getCollectionClass() {
    return BufferPolylineCollection;
  }

  _getPrimitiveClass() {
    return BufferPolyline;
  }

  _getMaterialClass() {
    return BufferPolylineMaterial;
  }

  /////////////////////////////////////////////////////////////////////////////
  // COLLECTION LIFECYCLE

  /**
   * See {@link BufferPrimitiveCollection#_cloneEmptyBaseArgs}.
   *
   * @param {BufferPrimitiveCollectionOptions} [options]
   * @returns {object}
   * @protected
   * @ignore
   */
  _cloneEmptyBaseArgs(options = Frozen.EMPTY_OBJECT) {
    return {
      ...super._cloneEmptyBaseArgs(options),
      widthUnits: this._widthUnits,
      ...options,
    };
  }

  /**
   * @param {BufferPrimitiveCollectionOptions} [options]
   * @returns {BufferPolylineCollection}
   * @override
   * @ignore
   */
  _cloneEmpty(options = Frozen.EMPTY_OBJECT) {
    return new BufferPolylineCollection(this._cloneEmptyBaseArgs(options));
  }

  /////////////////////////////////////////////////////////////////////////////
  // PRIMITIVE LIFECYCLE

  /**
   * Adds a new polyline to the collection, with the specified options. A
   * {@link BufferPolyline} instance is linked to the new polyline, using
   * the 'result' argument if given, or a new instance if not. For repeated
   * calls, prefer to reuse a single BufferPolyline instance rather than
   * allocating a new instance on each call.
   *
   * @param {Intersection<BufferPrimitiveOptions, BufferPolylineOptions>} options
   * @param {BufferPolyline} result
   * @returns {BufferPolyline}
   * @override
   */
  add(options, result = new BufferPolyline()) {
    super.add(options, result);

    const vertexOffset = this._positionCount;
    result._setUint32(BufferPolyline.Layout.POSITION_OFFSET_U32, vertexOffset);
    result._setUint32(BufferPolyline.Layout.POSITION_COUNT_U32, 0);

    if (defined(options.positions)) {
      result.setPositions(options.positions);
    }

    return result;
  }

  /////////////////////////////////////////////////////////////////////////////
  // RENDER

  /**
   * @param {FrameState} frameState
   * @ignore
   */
  update(frameState) {
    super.update(frameState);

    if (this._isRendered(frameState)) {
      this._renderContext = renderPolylines(
        this,
        frameState,
        this._renderContext,
      );
    }
  }

  /////////////////////////////////////////////////////////////////////////////
  // ACCESSORS

  /**
   * Updates vertex positions over the specified range of primitives. For
   * position-only updates to many primitives, `setPositions()` is more
   * efficient than updating each primitive individually.
   *
   * Argument `positions` must contain the same total number of vertices as the
   * target primitive range; vertices cannot be added/removed by this method.
   *
   * @param {TypedArray} positions
   * @param {number} primitiveOffset
   * @param {number} primitiveCount
   */
  setPositions(positions, primitiveOffset, primitiveCount) {
    const polyline = polylineScratch;

    this.get(primitiveOffset, polyline);
    const vertexOffset = polyline.vertexOffset;

    this.get(primitiveOffset + primitiveCount - 1, polyline);
    const vertexCount =
      polyline.vertexOffset + polyline.vertexCount - vertexOffset;

    //>>includeStart('debug', pragmas.debug);
    const srcConstructor = positions.constructor;
    const dstConstructor = this._positionView.constructor;
    assert(dstConstructor === srcConstructor, "Invalid array type");
    assert(vertexCount * 3 === positions.length, "Invalid array length");
    assert(
      primitiveOffset + primitiveCount <= this._primitiveCount,
      "Invalid primitive range",
    );
    //>>includeEnd('debug');

    this._positionView.set(positions, vertexOffset * 3);

    this._makeDirty(DirtyFlags.GEOMETRY, primitiveOffset, primitiveCount);
    this._makeDirtyBoundingVolume();
  }
}

export default BufferPolylineCollection;
