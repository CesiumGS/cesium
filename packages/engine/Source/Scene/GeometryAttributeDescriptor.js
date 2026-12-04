// @ts-check

import {
  AttributeType,
  Check,
  ComponentDatatype,
  DeveloperError,
  defined,
} from "@cesium/core";
import GeometryAttributeDomain from "./GeometryAttributeDomain.js";

/**
 * Identifies an attribute of a geometry by its name, such as
 * <code>POSITION</code>, <code>TEXCOORD_1</code> or <code>_TEMPERATURE</code>,
 * and describes its values, such as {@link AttributeType.VEC2} per vertex.
 * Two descriptors are equal when their names match.
 *
 * @see GeometryReader
 * @see GeometryWriter
 *
 * @example
 * const texCoord1 = new Cesium.GeometryAttributeDescriptor({
 *   name: "TEXCOORD_1",
 *   type: Cesium.AttributeType.VEC2,
 * });
 *
 * const temperature = new Cesium.GeometryAttributeDescriptor({
 *   name: "_TEMPERATURE",
 *   type: Cesium.AttributeType.SCALAR,
 * });
 */
class GeometryAttributeDescriptor {
  /** @type {string} */
  #name;
  /** @type {AttributeType} */
  #type;
  /** @type {GeometryAttributeDomain} */
  #domain;
  /** @type {ComponentDatatype|undefined} */
  #componentDatatype;

  /**
   * @param {object} options Object with the following properties:
   * @param {string} options.name The name that identifies the attribute, such as <code>TEXCOORD_1</code>.
   * @param {AttributeType} options.type The type of the values.
   * @param {GeometryAttributeDomain} [options.domain=GeometryAttributeDomain.VERTEX] What each value belongs to.
   * @param {ComponentDatatype} [options.componentDatatype] The datatype of the values read.
   *
   * @exception {DeveloperError} options.domain isn't a GeometryAttributeDomain.
   * @exception {DeveloperError} options.componentDatatype isn't a ComponentDatatype.
   */
  constructor(options) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options", options);
    Check.typeOf.string("options.name", options.name);
    Check.typeOf.string("options.type", options.type);
    if (
      defined(options.domain) &&
      !Object.values(GeometryAttributeDomain).includes(options.domain)
    ) {
      throw new DeveloperError(
        "options.domain isn't a GeometryAttributeDomain.",
      );
    }
    if (
      defined(options.componentDatatype) &&
      !(
        /** @type {any} */ (ComponentDatatype).validate(
          options.componentDatatype,
        )
      )
    ) {
      throw new DeveloperError(
        "options.componentDatatype isn't a ComponentDatatype.",
      );
    }
    //>>includeEnd('debug');

    this.#name = options.name;
    this.#type = options.type;
    this.#domain = options.domain ?? GeometryAttributeDomain.VERTEX;
    this.#componentDatatype = options.componentDatatype;
  }

  /**
   * The name that identifies the attribute, such as <code>POSITION</code>,
   * <code>TEXCOORD_1</code> or <code>_TEMPERATURE</code>.
   *
   * @type {string}
   * @readonly
   */
  get name() {
    return this.#name;
  }

  /**
   * The type of the values read and written for this attribute, such as
   * {@link AttributeType.VEC3} for positions and {@link AttributeType.VEC2}
   * for texture coordinates.
   *
   * @type {AttributeType}
   * @readonly
   */
  get type() {
    return this.#type;
  }

  /**
   * The number of values per element for this attribute, derived from {@link GeometryAttributeDescriptor#type}.
   * Matrices are read in column-major order.
   *
   * @type {number}
   * @readonly
   */
  get componentCount() {
    return /** @type {any} */ (AttributeType).getNumberOfComponents(this.#type);
  }

  /**
   * An attribute's domain. This indicates how the attribute should be interpreted:
   * e.g. as a value for a given vertex, as a value for a given vertex of a given face, etc.
   *
   * @type {GeometryAttributeDomain}
   * @readonly
   * @default GeometryAttributeDomain.VERTEX
   */
  get domain() {
    return this.#domain;
  }

  /**
   * The datatype of the values read: {@link ComponentDatatype.FLOAT} for
   * float (and normalized and quantized attributes), and the stored datatype for
   * other integer attributes. <code>undefined</code> if not specified.
   *
   * @type {ComponentDatatype|undefined}
   * @readonly
   */
  get componentDatatype() {
    return this.#componentDatatype;
  }

  /**
   * Returns <code>true</code> if the other descriptor has the same name.
   * Nothing else is compared, since a geometry can't have two attributes with
   * the same name.
   *
   * @param {GeometryAttributeDescriptor} [other] The descriptor to compare against.
   * @returns {boolean} <code>true</code> if the descriptors are equal, <code>false</code> otherwise.
   */
  equals(other) {
    return this === other || (defined(other) && this.#name === other.name);
  }
}

export default GeometryAttributeDescriptor;
