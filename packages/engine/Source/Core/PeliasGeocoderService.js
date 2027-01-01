// @ts-check

import { Cartesian3, Check, Rectangle, defined } from "@cesium/core";
import GeocodeType from "./GeocodeType.js";
import Resource from "./Resource.js";

/** @import Credit from "./Credit.js"; */
/** @import { GeocoderService } from "./GeocoderService.js"; */

/**
 * @typedef {object} PeliasFeature
 * @property {number[]} [bbox] West, south, east, north, in degrees.
 * @property {{ coordinates: number[] }} geometry
 * @property {{ label: string }} properties
 * @private
 */

/**
 * @typedef {object} PeliasResponse
 * @property {PeliasFeature[]} features
 * @property {object[]} [attributions]
 * @private
 */

/**
 * Provides geocoding via a {@link https://pelias.io/|Pelias} server.
 *
 * @example
 * // Configure a Viewer to use the Pelias server hosted by https://geocode.earth/
 * const viewer = new Cesium.Viewer('cesiumContainer', {
 *   geocoder: new Cesium.PeliasGeocoderService(new Cesium.Resource({
 *     url: 'https://api.geocode.earth/v1/',
 *       queryParameters: {
 *         api_key: '<Your geocode.earth API key>'
 *     }
 *   }))
 * });
 */
class PeliasGeocoderService {
  /**
   * @param {Resource|string} url The endpoint to the Pelias server.
   */
  constructor(url) {
    //>>includeStart('debug', pragmas.debug);
    Check.defined("url", url);
    //>>includeEnd('debug');

    this._url = Resource.createIfNeeded(url);
    this._url.appendForwardSlash();
  }

  /**
   * The Resource used to access the Pelias endpoint.
   * @type {Resource}
   * @readonly
   */
  get url() {
    return this._url;
  }

  /**
   * Gets the credit to display after a geocode is performed. Typically this is used to credit
   * the geocoder service.
   * @type {Credit|undefined}
   * @readonly
   */
  get credit() {
    return undefined;
  }

  /**
   * @function
   *
   * @param {string} query The query to be sent to the geocoder service
   * @param {GeocodeType} [type=GeocodeType.SEARCH] The type of geocode to perform.
   * @returns {Promise<GeocoderService.Result[]>}
   */
  async geocode(query, type) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.string("query", query);
    //>>includeEnd('debug');

    const resource = this._url.getDerivedResource({
      url: type === GeocodeType.AUTOCOMPLETE ? "autocomplete" : "search",
      queryParameters: {
        text: query,
      },
    });

    return resource
      .fetchJson()
      .then(function (/** @type {PeliasResponse} */ results) {
        return results.features.map(function (resultObject) {
          let destination;
          const bboxDegrees = resultObject.bbox;

          if (defined(bboxDegrees)) {
            destination = Rectangle.fromDegrees(
              bboxDegrees[0],
              bboxDegrees[1],
              bboxDegrees[2],
              bboxDegrees[3],
            );
          } else {
            const lon = resultObject.geometry.coordinates[0];
            const lat = resultObject.geometry.coordinates[1];
            destination = Cartesian3.fromDegrees(lon, lat);
          }

          return {
            displayName: resultObject.properties.label,
            destination: destination,
            attributions: results.attributions,
          };
        });
      });
  }
}

export default PeliasGeocoderService;
