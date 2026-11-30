/**
 * ion's content profile (CS-269 round 2, docs/design/content-profiles.md):
 * the Viewer's default content from Cesium ion, as data. Its resolver is
 * ion's; its terrain is `{ ion: 1 }` (Cesium World Terrain); its imagery
 * (Bing Maps Aerial through ion, asset 2), night lights (NASA's Black
 * Marble, asset 3812) and Moon map (Cesium Moon Terrain) are loaders until
 * imagery has a source kind (CS-555). Each loader imports ion's imagery or
 * Moon code the first time it is wanted, and a failed import is tried
 * again on the next ask, not kept.
 *
 * The token stays in closures: logging or stringifying a profile shows
 * none, and nothing here holds global state, so two profiles with two
 * tokens serve two Viewers on one page.
 */
import type { ContentLoader, ContentProfile } from "@cesium/core";
import { ionResolver } from "./IonResolver.ts";

/** Bing Maps Aerial through ion: the globe's default imagery. */
const ION_IMAGERY = 2;
/** NASA's Black Marble, the Earth at night (public domain). */
const ION_NIGHT_LIGHTS = 3812;

/**
 * What `ionProfile` takes.
 * @experimental
 */
export interface IonProfileOptions {
  /**
   * The application's access token. Absent: `ionDefaults.accessToken`,
   * read at each request; 2.0's evaluation token and its on-screen notice
   * wait for CS-1343.
   */
  readonly token?: string;
  /** ion's server (default: `ionDefaults.server`). */
  readonly server?: string;
}

/** `load` once at a time, kept when it succeeds and dropped when it fails. */
function retried<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () =>
    (pending ??= load().catch((error: unknown) => {
      pending = undefined;
      throw error;
    }));
}

const imageryModule = retried(() => import("./ionImagery.ts"));
const moonModule = retried(() => import("./moonMap.ts"));

/**
 * The Viewer's default content from Cesium ion:
 * `Viewer.create(element, { content: ionProfile({ token }) })`.
 * @experimental
 */
export function ionProfile(options: IonProfileOptions = {}): ContentProfile {
  const token = options.token;
  const server = options.server;
  const ion = () => ({
    ...(token !== undefined ? { accessToken: token } : {}),
    ...(server !== undefined ? { server } : {}),
  });
  const imagery: ContentLoader = () =>
    imageryModule().then((m) => m.BingImagery.fromIon(ION_IMAGERY, ion()));
  const nightLights: ContentLoader = () =>
    imageryModule().then((m) =>
      m.IonTmsImagery.fromIon(ION_NIGHT_LIGHTS, ion()),
    );
  const moonMap: ContentLoader = ({ signal }) =>
    moonModule().then((m) => m.loadIonMoonMap({ ...ion(), signal }));
  return Object.freeze({
    id: "ion",
    resolvers: Object.freeze([
      ionResolver({
        ...(token !== undefined ? { token } : {}),
        ...(server !== undefined ? { server } : {}),
      }),
    ]),
    globe: Object.freeze({
      terrain: Object.freeze({ ion: 1 }),
      imagery: Object.freeze([imagery]),
    }),
    nightLights,
    moonMap,
  });
}

/** @internal For tests: whether a module loader retries after a failure. */
export const retriedForTests = retried;
