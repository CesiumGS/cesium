// A host application's entry (CS-1696): it imports the engine from
// `cesium` and Cesium ion from `cesium/ion`, the second on
// demand, as a host that loads ion lazily does. test/ionFixtureApp.test.ts
// builds it with Vite and checks the build holds one copy of the request
// path. The page never runs: the build is the test's subject, and the call
// at the end keeps the app's code from being shaken out of it.
import { Engine, Tileset3D } from "cesium";

/** Loads ion asset `assetId` as a tileset: ion's headers go to the engine. */
export async function showIonAsset(assetId: number): Promise<Tileset3D> {
  const [engine, { resolveIonAsset }] = await Promise.all([
    Engine.create(),
    import("cesium/ion"),
  ]);
  const asset = await resolveIonAsset(assetId);
  return Tileset3D.load(engine, engine.createWorld(), asset.url, {
    headers: asset.headers,
  });
}

if (document.querySelector("canvas")) {
  void showIonAsset(96188);
}
