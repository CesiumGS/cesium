// @ts-check

import { Cartesian3, Check, Rectangle, combine, defined } from "@cesium/core";
import Credit from "./Credit.js";
import Resource from "./Resource.js";

/** @import { GeocoderService } from "./GeocoderService.js"; */

/**
 * @typedef {object} OpenCageLatLng
 * @property {number} lat
 * @property {number} lng
 * @private
 */

/**
 * @typedef {object} OpenCageBounds
 * @property {OpenCageLatLng} southwest
 * @property {OpenCageLatLng} northeast
 * @private
 */

/**
 * @typedef {object} OpenCageResult
 * @property {string} formatted
 * @property {OpenCageBounds} [bounds]
 * @property {OpenCageLatLng} geometry
 * @private
 */

/**
 * @typedef {object} OpenCageResponse
 * @property {OpenCageResult[]} results
 * @private
 */

/**
 * Provides geocoding via a {@link https://opencagedata.com/|OpenCage} server.
 *
 * @example
 * // Configure a Viewer to use the OpenCage Geocoder
 * const viewer = new Cesium.Viewer('cesiumContainer', {
 *   geocoder: new Cesium.OpenCageGeocoderService('https://api.opencagedata.com/geocode/v1/', '<API key>')
 * });
 */
class OpenCageGeocoderService {
  /**
   * @param {Resource|string} url The endpoint to the OpenCage server.
   * @param {string} apiKey The OpenCage API Key.
   * @param {object} [params] An object with the following properties (See https://opencagedata.com/api#forward-opt):
   * @param {number} [params.abbrv] When set to 1 we attempt to abbreviate and shorten the formatted string we return.
   * @param {number} [params.add_request] When set to 1 the various request parameters are added to the response for ease of debugging.
   * @param {string} [params.bounds] Provides the geocoder with a hint to the region that the query resides in.
   * @param {string} [params.countrycode] Restricts the results to the specified country or countries (as defined by the ISO 3166-1 Alpha 2 standard).
   * @param {string} [params.jsonp] Wraps the returned JSON with a function name.
   * @param {string} [params.language] An IETF format language code.
   * @param {number} [params.limit] The maximum number of results we should return.
   * @param {number} [params.min_confidence] An integer from 1-10. Only results with at least this confidence will be returned.
   * @param {number} [params.no_annotations] When set to 1 results will not contain annotations.
   * @param {number} [params.no_dedupe] When set to 1 results will not be deduplicated.
   * @param {number} [params.no_record] When set to 1 the query contents are not logged.
   * @param {number} [params.pretty] When set to 1 results are 'pretty' printed for easier reading. Useful for debugging.
   * @param {string} [params.proximity] Provides the geocoder with a hint to bias results in favour of those closer to the specified location (For example: 41.40139,2.12870).
   *
   */
  constructor(url, apiKey, params) {
    //>>includeStart('debug', pragmas.debug);
    Check.defined("url", url);
    Check.defined("apiKey", apiKey);
    if (defined(params)) {
      Check.typeOf.object("params", params);
    }
    //>>includeEnd('debug');

    url = Resource.createIfNeeded(url);
    url.appendForwardSlash();
    url.setQueryParameters({ key: apiKey });
    this._url = url;
    this._params = params ?? {};
    this._credit = new Credit(
      `Geodata copyright <a href="https://www.openstreetmap.org/">OpenStreetMap</a> contributors`,
      false,
    );
  }

  /**
   * The Resource used to access the OpenCage endpoint.
   * @type {Resource}
   * @readonly
   */
  get url() {
    return this._url;
  }

  /**
   * Optional params passed to OpenCage in order to customize geocoding
   * @type {object}
   * @readonly
   */
  get params() {
    return this._params;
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

    const resource = this._url.getDerivedResource({
      url: "json",
      queryParameters: combine(this._params, { q: query }),
    });
    return resource
      .fetchJson()
      .then(function (/** @type {OpenCageResponse} */ response) {
        return response.results.map(function (resultObject) {
          let destination;
          const bounds = resultObject.bounds;

          if (defined(bounds)) {
            destination = Rectangle.fromDegrees(
              bounds.southwest.lng,
              bounds.southwest.lat,
              bounds.northeast.lng,
              bounds.northeast.lat,
            );
          } else {
            const { lng, lat } = resultObject.geometry;
            destination = Cartesian3.fromDegrees(lng, lat);
          }

          return {
            displayName: resultObject.formatted,
            destination: destination,
          };
        });
      });
  }
}

export default OpenCageGeocoderService;
