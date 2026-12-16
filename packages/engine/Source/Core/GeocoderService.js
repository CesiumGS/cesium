// @ts-check

import { DeveloperError, defined } from "@cesium/core";
import Credit from "./Credit.js";
/** @import { Cartesian3 } from "@cesium/core"; */
/** @import { Rectangle } from "@cesium/core"; */
/** @import GeocodeType from "./GeocodeType.js"; */

/**
 * @typedef {object} GeocoderService.Result
 * @property {string} displayName The display name for a location
 * @property {Rectangle|Cartesian3} destination The bounding box for a location
 * @property {object[]} [attributions]
 */

/**
 * Provides geocoding through an external service. This type describes an interface and
 * is not intended to be used.
 * @alias GeocoderService
 * @constructor
 *
 * @see BingMapsGeocoderService
 * @see PeliasGeocoderService
 * @see OpenCageGeocoderService
 */
export class GeocoderService {
  constructor() {
    DeveloperError.throwInstantiationError();
  }

  /**
   * Gets the credit to display after a geocode is performed. Typically this is used to credit
   * the geocoder service.
   * @type {Credit|undefined}
   * @readonly
   */
  get credit() {
    return DeveloperError.throwInstantiationError();
  }

  /**
   * Parses credits from the geocoder result attributions, if present.
   * @param {GeocoderService.Result} geocoderResult The geocoder result
   * @returns {Credit[]|undefined} A list of credits if present in the result, otherwise undefined
   */
  static getCreditsFromResult(geocoderResult) {
    if (defined(geocoderResult.attributions)) {
      return geocoderResult.attributions.map(Credit.getIonCredit);
    }

    return undefined;
  }
}

/**
 * @function
 *
 * @param {string} query The query to be sent to the geocoder service
 * @param {GeocodeType} [type=GeocodeType.SEARCH] The type of geocode to perform.
 * @returns {Promise<GeocoderService.Result[]>}
 */
GeocoderService.prototype.geocode = DeveloperError.throwInstantiationError;
export default GeocoderService;
