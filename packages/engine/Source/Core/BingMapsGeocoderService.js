// @ts-check

import {
  Check,
  DeveloperError,
  Frozen,
  Rectangle,
  defined,
} from "@cesium/core";
import Credit from "./Credit.js";
import Resource from "./Resource.js";

/** @import { GeocoderService } from "./GeocoderService.js"; */

const url = "https://dev.virtualearth.net/REST/v1/Locations";

/**
 * @typedef {object} BingMapsGeocodeResource
 * @property {string} name
 * @property {number[]} bbox South, west, north, east, in degrees.
 * @private
 */

/**
 * @typedef {object} BingMapsGeocodeResourceSet
 * @property {BingMapsGeocodeResource[]} resources
 * @private
 */

/**
 * @typedef {object} BingMapsGeocodeResponse
 * @property {BingMapsGeocodeResourceSet[]} resourceSets
 * @private
 */

/**
 * Provides geocoding through Bing Maps.
 *
 * @see {@link https://www.microsoft.com/en-us/maps/bing-maps/product|Microsoft Bing Maps Platform APIs Terms Of Use}
 */
class BingMapsGeocoderService {
  /**
   * @param {object} options Object with the following properties:
   * @param {string} options.key A key to use with the Bing Maps geocoding service
   * @param {string} [options.culture] A Bing Maps {@link https://docs.microsoft.com/en-us/bingmaps/rest-services/common-parameters-and-types/supported-culture-codes|Culture Code} to return results in a specific culture and language.
   */
  constructor(options) {
    options = options ?? Frozen.EMPTY_OBJECT;
    const key = options.key;
    //>>includeStart('debug', pragmas.debug);
    if (!defined(key)) {
      throw new DeveloperError("options.key is required.");
    }
    //>>includeEnd('debug');

    this._key = key;

    /** @type {Object<string, string>} */
    const queryParameters = {
      key: key,
    };

    if (defined(options.culture)) {
      queryParameters.culture = options.culture;
    }

    this._resource = new Resource({
      url: url,
      queryParameters: queryParameters,
    });

    this._credit = new Credit(
      `<img src="http:\/\/dev.virtualearth.net\/Branding\/logo_powered_by.png"\/>`,
      false,
    );
  }

  /**
   * The URL endpoint for the Bing geocoder service
   * @type {string}
   * @readonly
   */
  get url() {
    return url;
  }

  /**
   * The key for the Bing geocoder service
   * @type {string}
   * @readonly
   */
  get key() {
    return this._key;
  }

  /**
   * Gets the credit to display after a geocode is performed. Typically this is used to credit
   * the geocoder service.
   * @type {Credit|undefined}
   * @readonly
   */
  get credit() {
    return this._credit;
  }

  /**
   * @function
   *
   * @param {string} query The query to be sent to the geocoder service
   * @returns {Promise<GeocoderService.Result[]>}
   */
  async geocode(query) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.string("query", query);
    //>>includeEnd('debug');

    const resource = this._resource.getDerivedResource({
      queryParameters: {
        query: query,
      },
    });

    return resource
      .fetchJsonp("jsonp")
      .then(function (/** @type {BingMapsGeocodeResponse} */ result) {
        if (result.resourceSets.length === 0) {
          return [];
        }

        const results = result.resourceSets[0].resources;

        return results.map(function (resource) {
          const bbox = resource.bbox;
          const south = bbox[0];
          const west = bbox[1];
          const north = bbox[2];
          const east = bbox[3];
          return {
            displayName: resource.name,
            destination: Rectangle.fromDegrees(west, south, east, north),
          };
        });
      });
  }
}

export default BingMapsGeocoderService;
