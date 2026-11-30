/**
 * @cesium/ion: Cesium ion behind the engine's interfaces (CS-269). An asset
 * resolver for the content-source seam (`ionResolver`), the Viewer's
 * default content from ion (`ionProfile`), ion's asset lookup
 * (`resolveIonAsset`, `ionDefaults`), the imagery ion serves
 * (`IonTmsImagery`, `BingImagery`) on core's `ImageryProvider`, and the
 * Moon's map from Cesium Moon Terrain (`loadIonMoonMap`). Core imports none
 * of it, so a host can leave ion out or put its own resolver in its place.
 *
 * @packageDocumentation
 */
export {
  ionDefaults,
  resolveIonAsset,
  type IonAsset,
  type IonOptions,
} from "./ion.ts";
export { ionResolver, type IonResolverOptions } from "./IonResolver.ts";
export { ionProfile, type IonProfileOptions } from "./profile.ts";
export { BingImagery, IonTmsImagery } from "./ionImagery.ts";
export { CESIUM_MOON_TERRAIN, loadIonMoonMap } from "./moonMap.ts";
