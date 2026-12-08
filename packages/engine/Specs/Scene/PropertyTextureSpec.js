import {
  ModelComponents,
  PropertyTexture,
  MetadataClass,
} from "../../index.js";

describe("Scene/PropertyTexture", function () {
  let classDefinition;
  let textureReader0;
  let textureReader1;
  let extras;
  let extensions;
  let propertyTexture;

  beforeAll(function () {
    classDefinition = MetadataClass.fromJson({
      id: "map",
      class: {
        properties: {
          color: {
            type: "VEC3",
            componentType: "UINT8",
          },
          intensity: {
            type: "SCALAR",
            componentType: "UINT8",
          },
          ortho: {
            type: "SCALAR",
            componentType: "UINT8",
            normalized: true,
          },
        },
      },
    });

    textureReader0 = new ModelComponents.TextureReader();
    textureReader0.imageLoader = {};
    textureReader1 = new ModelComponents.TextureReader();
    textureReader1.imageLoader = {};

    extras = {
      description: "Extra",
    };

    extensions = {
      EXT_other_extension: {},
    };

    const propertyTextureJson = {
      class: "map",
      extras: extras,
      extensions: extensions,
      properties: {
        color: {
          channels: [0, 1, 2],
          index: 0,
          texCoord: 0,
        },
        intensity: {
          channels: [3],
          index: 0,
          texCoord: 0,
        },
        ortho: {
          channels: [0],
          index: 1,
          texCoord: 0,
        },
      },
    };

    propertyTexture = new PropertyTexture({
      propertyTexture: propertyTextureJson,
      class: classDefinition,
      textureReaders: {
        0: textureReader0,
        1: textureReader1,
      },
    });
  });

  it("creates property texture", function () {
    expect(propertyTexture.class).toBe(classDefinition);
    expect(propertyTexture.extras).toBe(extras);
    expect(propertyTexture.extensions).toBe(extensions);
    expect(
      propertyTexture.getProperty("intensity").textureReader.imageLoader,
    ).toBe(textureReader0.imageLoader);
    expect(propertyTexture.getProperty("ortho").textureReader.imageLoader).toBe(
      textureReader1.imageLoader,
    );
  });

  it("constructor throws without propertyTexture", function () {
    expect(function () {
      return new PropertyTexture({
        class: classDefinition,
        textureReaders: {},
      });
    }).toThrowDeveloperError();
  });

  it("constructor throws without class", function () {
    expect(function () {
      return new PropertyTexture({
        propertyTexture: {},
        textureReaders: {},
      });
    }).toThrowDeveloperError();
  });

  it("constructor throws without textureReaders", function () {
    expect(function () {
      return new PropertyTexture({
        propertyTexture: {},
        class: classDefinition,
      });
    }).toThrowDeveloperError();
  });

  it("getProperty returns property texture property", function () {
    expect(propertyTexture.getProperty("color")).toBeDefined();
    expect(propertyTexture.getProperty("intensity")).toBeDefined();
    expect(propertyTexture.getProperty("ortho")).toBeDefined();
  });

  it("getProperty returns undefined if the property doesn't exist", function () {
    expect(propertyTexture.getProperty("other")).toBeUndefined();
  });

  it("getProperty throws if propertyId is undefined", function () {
    expect(function () {
      propertyTexture.getProperty(undefined);
    }).toThrowDeveloperError();
  });
});
