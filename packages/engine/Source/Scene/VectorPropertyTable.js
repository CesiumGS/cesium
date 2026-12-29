// @ts-check

import { defined } from "@cesium/core";

/**
 * Minimal batch-table-compatible wrapper over a plain feature property array,
 * satisfying the interface used by {@link Cesium3DTileVectorFeature}
 * (hasProperty, getProperty, getPropertyIds, featuresLength, etc.) without
 * requiring a Model or Cesium3DTileBatchTable.
 *
 * @ignore
 */
class VectorPropertyTable {
  /**
   * @param {Array<Object.<string, *>|null>} properties Feature properties, indexed by feature ID.
   * @param {number} [byteLength] Precomputed by the tile worker.
   */
  constructor(properties, byteLength = undefined) {
    this._properties = properties;
    /** @type {number|undefined} */
    this._byteLength = byteLength;
  }

  get featuresLength() {
    return this._properties.length;
  }

  /**
   * Estimated memory used by the feature properties, in bytes.
   * @type {number}
   */
  get batchTableByteLength() {
    if (!defined(this._byteLength)) {
      this._byteLength = estimatePropertiesByteLength(this._properties);
    }
    return this._byteLength;
  }

  /**
   * @param {number} featureId
   * @param {string} name
   * @returns {boolean}
   */
  hasProperty(featureId, name) {
    const props = this._properties[featureId];
    return defined(props) && name in props;
  }

  /**
   * @param {number} featureId
   * @param {string} name
   * @returns {*}
   */
  getProperty(featureId, name) {
    return this._properties[featureId]?.[name];
  }

  /**
   * Plain feature properties carry no semantic definitions.
   * @param {number} _featureId
   * @param {string} _name
   * @returns {boolean}
   */
  hasPropertyBySemantic(_featureId, _name) {
    return false;
  }

  /**
   * @param {number} _featureId
   * @param {string} _name
   * @returns {undefined}
   */
  getPropertyBySemantic(_featureId, _name) {
    return undefined;
  }

  /**
   * @param {number} featureId
   * @param {string[]} [results]
   * @returns {string[]}
   */
  getPropertyIds(featureId, results) {
    results = results ?? [];
    results.length = 0;
    const props = this._properties[featureId];
    if (defined(props)) {
      for (const name of Object.keys(props)) {
        results.push(name);
      }
    }
    return results;
  }

  /**
   * @param {number} _featureId
   * @param {string} _className
   * @returns {boolean}
   */
  isClass(_featureId, _className) {
    return false;
  }

  /**
   * @param {number} _featureId
   * @param {string} _className
   * @returns {boolean}
   */
  isExactClass(_featureId, _className) {
    return false;
  }

  /**
   * @param {number} _featureId
   * @returns {string|undefined}
   */
  getExactClassName(_featureId) {
    return undefined;
  }
}

/**
 * Estimates the binary property-table payload using the same scalar, boolean,
 * string and offset encoding as the glTF metadata path.
 *
 * @param {Array<Object.<string, *>|null>} properties
 * @returns {number} The estimated byte length.
 * @private
 */
function estimatePropertiesByteLength(properties) {
  /** @type {Map<string, string>} */
  const propertyTypes = new Map();
  for (const props of properties) {
    if (!defined(props)) {
      continue;
    }
    for (const [name, value] of Object.entries(props)) {
      if (!defined(value)) {
        continue;
      }
      const jsType = typeof value;
      const type =
        jsType === "string"
          ? "STRING"
          : jsType === "number"
            ? "SCALAR"
            : jsType === "boolean"
              ? "BOOLEAN"
              : "STRING";
      const existing = propertyTypes.get(name);
      if (!defined(existing)) {
        propertyTypes.set(name, type);
      } else if (existing !== type) {
        propertyTypes.set(name, "STRING");
      }
    }
  }

  const count = properties.length;
  const encoder = new TextEncoder();
  let byteLength = 0;
  for (const [name, type] of propertyTypes) {
    if (type === "SCALAR") {
      byteLength += 8 * count;
      continue;
    }
    if (type === "BOOLEAN") {
      byteLength += Math.ceil(count / 8);
      continue;
    }
    byteLength += 4 * (count + 1);
    let previous;
    let size = 0;
    for (const props of properties) {
      const raw = props?.[name];
      const value = !defined(raw)
        ? ""
        : typeof raw === "string"
          ? raw
          : String(raw);
      if (value !== previous) {
        size = encoder.encode(value).byteLength;
        previous = value;
      }
      byteLength += size;
    }
  }
  return byteLength;
}

export default VectorPropertyTable;
export { estimatePropertiesByteLength };
