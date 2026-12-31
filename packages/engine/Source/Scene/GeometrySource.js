// @ts-check

import { DeveloperError } from "@cesium/core";
/** @import GeometryReader from "./GeometryReader.js"; */
/** @import GeometryWriter from "./GeometryWriter.js"; */

/**
 * An object that owns geometry: a {@link GeometryReader} and
 * {@link GeometryWriter} for it. The geometry is in its own local space; where
 * it's placed in the scene isn't part of this interface.
 *
 * @interface
 *
 * @see GeometryReader
 * @see GeometryWriter
 * @see ModelPrimitive
 */
class GeometrySource {
  constructor() {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Reads the geometry, in its local space.
   *
   * @type {GeometryReader}
   * @readonly
   */
  get geometryReader() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Writes the geometry, in its local space.
   *
   * @type {GeometryWriter}
   * @readonly
   */
  get geometryWriter() {
    return DeveloperError.throwInstantiationError();
  }
}

export default GeometrySource;
