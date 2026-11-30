---
"@cesium/core": major
"@cesium/next": major
"@cesium/ui": major
"@cesium/ion": minor
---

Cesium ion is a module of its own, `@cesium/ion`, published through the umbrella as `@cesium/next/ion`. `ionDefaults`, `resolveIonAsset`, `IonAsset`, `IonOptions`, `IonTmsImagery`, `BingImagery`, `loadIonMoonMap` and `CESIUM_MOON_TERRAIN` move there from the main entry, and the core imports none of ion.

A Viewer's default content is now a content profile. `Viewer.create(element, { content: ionProfile({ token }) })` gives ion's imagery, terrain, night lights and Moon map, and resolves `addTileset({ ion: 96188 })`. With no `content`, a Viewer shows the ellipsoid and the star and Moon maps it ships and makes no request for content, where it used to start with ion's imagery. `ViewerOptions.accessToken` is gone: a token belongs to its profile or resolver, and a second token is a second resolver, `ionResolver({ id: "ion-team", token })`. `addTileset`'s `{ ion, accessToken }` form is gone too: pass `{ ion: 96188 }`, which the profile's resolvers resolve with their own token. A piece of the profile that fails to load shows a `"contentFailed"` warning and the Viewer goes on without it. `@cesium/next/ui` re-exports `@cesium/ui` unchanged.

To serve your own content, write a resolver with `defineResolver` and check it with `checkResolver`, the conformance kit, which ion's resolver also passes. `ITwinResolver`, new in `@cesium/core`, resolves `{ resolver: "itwin", id }` to an iModel's latest 3D Tiles export, with a share key or access token it keeps to itself. A `ContentProfile` lists your references by role, and `engine.open(ref, { resolvers })` asks a profile's resolvers first. Tilesets take a declared name for their stable IDs (`TilesetOptions.name`). ion's resolver names an asset with its version, such as `ion:96188:v3`, and a tileset's canonical URL no longer keeps ion's `v` query parameter.
