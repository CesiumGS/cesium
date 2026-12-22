# @cesium/gltf

[![Build Status](https://github.com/CesiumGS/cesium/actions/workflows/dev.yml/badge.svg)](https://github.com/CesiumGS/cesium/actions/workflows/dev.yml)
[![npm](https://img.shields.io/npm/v/@cesium/gltf)](https://www.npmjs.com/package/@cesium/gltf)
[![Docs](https://img.shields.io/badge/docs-online-orange.svg)](https://cesium.com/learn/)

![Cesium](https://github.com/CesiumGS/cesium/wiki/logos/Cesium_Logo_Color.jpg)

[CesiumJS](../../README.md) is a JavaScript library for creating 3D globes and 2D maps in a web browser without a plugin.

`@cesium/gltf` contains CesiumJS's glTF parsing and transformation utilities, independent of Cesium rendering and resource loading code.

---

[**Examples**](https://sandcastle.cesium.com/) :earth_asia: [**Docs**](https://cesium.com/learn/cesiumjs-learn/) :earth_americas: [**Website**](https://cesium.com/cesiumjs) :earth_africa: [**Forum**](https://community.cesium.com/) :earth_asia: [**User Stories**](https://cesium.com/user-stories/)

---

## Install

`@cesium/gltf` is published as ES modules with full typing support.

Install with npm:

```sh
npm install @cesium/gltf --save
```

Or, install with yarn:

```sh
yarn add @cesium/gltf
```

## Generated glTF types

`SchemaTypes` contains TypeScript types for glTF JSON, generated from the [glTF JSON Schemas](https://github.com/KhronosGroup/glTF/tree/main/specification/2.0/schema): `Gltf1` for glTF 1.0, `Gltf2` for glTF 2.0 and 2.1, and a namespace for each extension, such as `EXT_structural_metadata`. Don't edit them by hand; regenerate them as described below.

`scripts/gltfSchemaSources.json` lists where each schema comes from. `npm run download-schemas -w @cesium/gltf` downloads the listed schemas into `Build/Schemas`, and `npm run generate-types -w @cesium/gltf` generates the types from them.

### Adding an extension

When CesiumJS adds support for a glTF extension, add the extension to the generated types:

1. Add an entry for the extension to `scripts/gltfSchemaSources.json`, as described below.
2. Run `npm run download-schemas -w @cesium/gltf`.
3. Run `npm run generate-types -w @cesium/gltf`.
4. Run `npm run tsc -w @cesium/gltf`.
5. Commit `gltfSchemaSources.json` with the regenerated files in `SchemaTypes`.

For example, this entry adds `3DTILES_shape_ellipsoid_region`, whose schema appears in a glTF 2.1 shape's `extensions`:

```json
"3DTILES_shape_ellipsoid_region": {
  "repository": "CesiumGS/glTF",
  "branch": "3d-tiles-2.0",
  "commit": "e68efc9086f60743c331a2c757a1ffadcdb5d532",
  "schemaDirectory": "extensions/2.1/Vendor/3DTILES_shape_ellipsoid_region/schema",
  "core": ["2.1"],
  "extends": {
    "shape.3DTILES_shape_ellipsoid_region.schema.json": ["shape"]
  }
}
```

### Updating a schema

To use a newer version of a schema, change its `commit`, and its `branch` if needed, then follow steps 2 to 5 above. In the pull request, link the upstream changes, such as `https://github.com/KhronosGroup/glTF/compare/<old commit>...<new commit>`.

### Entries in `gltfSchemaSources.json`

`core` has an entry for each glTF version: `1.0`, `2.0`, and `2.1`. `extensions` has an entry for each extension, with these properties:

- `repository`: The GitHub repository with the schemas.
- `branch`: The branch that `commit` is from. The scripts don't read it; it records where to look for newer versions.
- `commit`: The commit to download the schemas from.
- `schemaDirectory`: The directory in the repository with the extension's `*.schema.json` files.
- `core`: The glTF versions the extension applies to: `1.0`, `2.x` for glTF 2.0 and later, or `2.1` for an extension that uses anything glTF 2.1 adds, such as shapes.
- `extends`: For each of the extension's schemas that can appear in an object's `extensions`, the objects it can appear in. List every such schema: a schema left out still gets a type, but no object's `extensions` refers to it. Name an object by its schema file name without `.schema.json`:
  - a glTF object, like `node` or `material.textureInfo`, or `glTF` for the root object;
  - `*` for any glTF object;
  - an object of another extension, as `<extension name>/<schema>`, like `EXT_geospatial_crs/EXT_geospatial_crs`.

An extension without a published schema, like `KHR_mesh_quantization`, has only `core`, and gets no types.

## Community

Have questions? Ask them on the [community forum](https://community.cesium.com/).

Interested in contributing? See [CONTRIBUTING.md](../../CONTRIBUTING.md). :heart:

## License

[Apache 2.0](http://www.apache.org/licenses/LICENSE-2.0.html). CesiumJS is free for both commercial and non-commercial use.
