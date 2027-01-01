// @ts-check

import { Check, DeveloperError, Frozen, defined } from "@cesium/core";
import Credit from "./Credit.js";
import Ion from "./Ion.js";
import IonGeocodeProviderType from "./IonGeocodeProviderType.js";
import PeliasGeocoderService from "./PeliasGeocoderService.js";
import Resource from "./Resource.js";

/** @import Scene from "../Scene/Scene.js"; */
/** @import { GeocoderService } from "./GeocoderService.js"; */
/** @import GeocodeType from "./GeocodeType.js"; */

/**
 * @param {*} geocodeProviderType
 * @throws {DeveloperError}
 * @private
 */
function validateIonGeocodeProviderType(geocodeProviderType) {
  if (
    !Object.values(IonGeocodeProviderType).some(
      (value) => value === geocodeProviderType,
    )
  ) {
    throw new DeveloperError(
      `Invalid geocodeProviderType: "${geocodeProviderType}"`,
    );
  }
}

const providerToParameterMap = Object.freeze({
  [IonGeocodeProviderType.GOOGLE]: "google",
  [IonGeocodeProviderType.BING]: "bing",
  [IonGeocodeProviderType.DEFAULT]: undefined,
});

/**
 * @param {IonGeocodeProviderType} provider
 * @returns {string|undefined} The query parameter value, or undefined for the default provider.
 * @private
 */
function providerToQueryParameter(provider) {
  return providerToParameterMap[provider];
}

/**
 * @param {string|undefined} parameter The value of the `geocoder` query parameter.
 * @returns {IonGeocodeProviderType}
 * @private
 */
function queryParameterToProvider(parameter) {
  return Object.entries(providerToParameterMap).find(
    (entry) => entry[1] === parameter,
  )[0];
}

/**
 * Provides geocoding through Cesium ion.
 *
 * @see Ion
 */
class IonGeocoderService {
  /**
   * @param {object} options Object with the following properties:
   * @param {Scene} options.scene The scene
   * @param {string} [options.accessToken=Ion.defaultAccessToken] The access token to use.
   * @param {string|Resource} [options.server=Ion.defaultServer] The resource to the Cesium ion API server.
   * @param {IonGeocodeProviderType} [options.geocodeProviderType=IonGeocodeProviderType.DEFAULT] The geocoder the Cesium ion API server should use to fulfill this request.
   *
   */
  constructor(options) {
    options = options ?? Frozen.EMPTY_OBJECT;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options.scene", options.scene);
    //>>includeEnd('debug');

    const geocodeProviderType =
      options.geocodeProviderType ?? IonGeocodeProviderType.DEFAULT;
    //>>includeStart('debug', pragmas.debug);
    validateIonGeocodeProviderType(geocodeProviderType);
    //>>includeEnd('debug');

    const accessToken = options.accessToken ?? Ion.defaultAccessToken;
    const server = Resource.createIfNeeded(options.server ?? Ion.defaultServer);
    server.appendForwardSlash();

    const defaultTokenCredit = Ion.getDefaultTokenCredit(accessToken);
    if (defined(defaultTokenCredit)) {
      // @ts-expect-error Scene.frameState is defined with Object.defineProperties, which TypeScript can't see until Scene is converted to an ES6 class.
      options.scene.frameState.creditDisplay.addStaticCredit(
        Credit.clone(defaultTokenCredit),
      );
    }

    const searchEndpoint = server.getDerivedResource({
      url: "v1/geocode",
    });

    if (defined(accessToken)) {
      searchEndpoint.appendQueryParameters({ access_token: accessToken });
    }

    this._accessToken = accessToken;
    this._server = server;
    this._pelias = new PeliasGeocoderService(searchEndpoint);
    // geocoderProviderType isn't stored here directly but instead relies on the
    // query parameters of this._pelias.url.  Use the setter logic to update value.
    this.geocodeProviderType = geocodeProviderType;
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
   * The geocoding service that Cesium ion API server should use to fulfill geocding requests.
   * @type {IonGeocodeProviderType}
   * @default IonGeocodeProviderType.DEFAULT
   */
  get geocodeProviderType() {
    return queryParameterToProvider(
      // @ts-expect-error Resource.queryParameters is defined with Object.defineProperties, which TypeScript can't see until Resource is an ES6 class.
      this._pelias.url.queryParameters["geocoder"],
    );
  }

  set geocodeProviderType(geocodeProviderType) {
    validateIonGeocodeProviderType(geocodeProviderType);
    const query = {
      // @ts-expect-error Resource.queryParameters is defined with Object.defineProperties, which TypeScript can't see until Resource is an ES6 class.
      ...this._pelias.url.queryParameters,
      geocoder: providerToQueryParameter(geocodeProviderType),
    };
    // Delete the geocoder parameter to prevent sending &geocoder=undefined in the query
    if (!defined(query.geocoder)) {
      delete query.geocoder;
    }
    this._pelias.url.setQueryParameters(query);
  }

  /**
   * @function
   *
   * @param {string} query The query to be sent to the geocoder service
   * @param {GeocodeType} [type=GeocodeType.SEARCH] The type of geocode to perform.
   * @returns {Promise<GeocoderService.Result[]>}
   */
  async geocode(query, type) {
    return this._pelias.geocode(query, type);
  }
}

export default IonGeocoderService;
