/**
 * Cesium ion as an asset resolver on the content-source seam (CS-269,
 * CS-846 A): an `{ ion: id }` reference in; where the asset lives, its
 * renewable credential, its credits and its kind out. Ion is one resolver
 * among others (plain URLs, iTwin, a host's own), not a source.
 */
import {
  Credential,
  defineResolver,
  type AssetRef,
  type AssetResolver,
  type FetchProvider,
  type ResolvedAsset,
} from "@cesium/core";
import { defineReservedResolver } from "@cesium/core/internal";
import { ionDefaults, resolveIonAssetWith } from "./ion.ts";

/**
 * Ion's asset types and the source kinds that read them. A type not here
 * (imagery, which the globe's imagery providers read) resolves with no
 * kind, and the engine asks each registered kind.
 */
const KINDS: Readonly<Record<string, string>> = {
  "3DTILES": "3d-tiles",
  TERRAIN: "quantized-mesh",
  GLTF: "gltf",
  CZML: "czml",
  KML: "kml",
  GEOJSON: "geojson",
};

/**
 * What `ionResolver` takes. The token stays in the resolver's closure,
 * never in a property, a reference or the resolver object.
 * @experimental
 */
export interface IonResolverOptions {
  /**
   * The resolver's ID (default `ion`, which accepts `{ ion: id }`). Another
   * ID is a second ion resolver with a token of its own, named by
   * `{ resolver: <its id>, id: "96188" }`.
   */
  readonly id?: string;
  /** The access token (default: `ionDefaults.accessToken`, read at each resolve). */
  readonly token?: string;
  /** ion's server (default: `ionDefaults.server`). */
  readonly server?: string;
}

/**
 * Cesium ion's resolver: an asset reference in; the asset's URL as ion
 * gives it (an asset another service serves through ion keeps that
 * service's key in it), its renewable asset token, its credits and its
 * kind out. Its endpoint requests go through the engine's provider
 * (`init.fetch`), and endpoints are reused for 45 minutes
 * (`resolveIonAsset`); the asset token renews on a 401.
 *
 * The token goes only to the resolver's own server: a reference is data,
 * so one that names another `server` is refused rather than sent the
 * token. It names an asset with its version, `ion:96188:v3`, from the `v`
 * its URL carries, so a new version gives new feature IDs (CS-1084 A); an
 * asset whose URL carries no version gets no name, and the engine mints a
 * session name at `open`.
 * @experimental
 */
export function ionResolver(options: IonResolverOptions = {}): AssetResolver {
  const id = options.id ?? "ion";
  const token = options.token;
  const configured = options.server;
  const assetOf = (ref: AssetRef): number | undefined =>
    id === "ion"
      ? "ion" in ref
        ? ref.ion
        : undefined
      : "resolver" in ref &&
          ref.resolver === id &&
          /^[1-9]\d{0,15}$/.test(ref.id)
        ? Number(ref.id)
        : undefined;
  const definition = {
    id,
    accepts: (ref: AssetRef) => assetOf(ref) !== undefined,
    async resolve(
      ref: AssetRef,
      init: { readonly signal: AbortSignal; readonly fetch: FetchProvider },
    ): Promise<ResolvedAsset> {
      const assetId = assetOf(ref)!;
      const server = configured ?? ionDefaults.server;
      if (
        "ion" in ref &&
        ref.server !== undefined &&
        !sameServer(ref.server, server)
      ) {
        throw new Error(
          "ionResolver: the reference names a server other than the resolver's; its token goes only to its own.",
        );
      }
      const asset = await resolveIonAssetWith(assetId, {
        ...(token !== undefined ? { accessToken: token } : {}),
        server,
        fetch: init.fetch,
      });
      const kind = KINDS[asset.type];
      const credentials = Credential.of(asset.headers);
      return {
        ...(kind !== undefined ? { kind } : {}),
        url: new URL(asset.url),
        ...(credentials ? { credentials } : {}),
        credits: asset.attributions,
        ...(asset.name !== undefined ? { name: asset.name } : {}),
      };
    },
  };
  return id === "ion"
    ? defineReservedResolver(definition)
    : defineResolver(definition);
}

/** Whether two server URLs name one server (the same origin and path). */
function sameServer(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return (
      x.origin === y.origin &&
      x.pathname.replace(/\/?$/, "/") === y.pathname.replace(/\/?$/, "/")
    );
  } catch {
    return false;
  }
}
