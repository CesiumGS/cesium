import { Matrix3 } from "@cesium/core";
import {
  ModelComponents,
  PropertyTextureProperty,
  MetadataClassProperty,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureWrap,
} from "../../index.js";

describe("Scene/PropertyTextureProperty", function () {
  let classProperty;
  let texture;
  let imageLoader;
  let textureReaders;
  let extras;
  let extensions;
  let propertyTextureProperty;

  beforeAll(function () {
    classProperty = MetadataClassProperty.fromJson({
      id: "color",
      property: {
        array: true,
        type: "SCALAR",
        componentType: "UINT8",
        count: 3,
      },
    });

    // Properties only pass these along, so any objects will do
    texture = {};
    imageLoader = {};

    const textureReader = new ModelComponents.TextureReader();
    textureReader.texture = texture;
    textureReader.imageLoader = imageLoader;
    textureReader.wrapS = TextureWrap.CLAMP_TO_EDGE;
    textureReader.wrapT = TextureWrap.MIRRORED_REPEAT;
    textureReader.minFilter = TextureMinificationFilter.NEAREST;
    textureReader.magFilter = TextureMagnificationFilter.LINEAR;
    textureReaders = {
      0: textureReader,
    };

    extras = {
      description: "Extra",
    };

    extensions = {
      KHR_texture_transform: {
        offset: [0.5, 0.5],
        scale: [0.1, 0.2],
        texCoord: 1,
      },
    };

    const property = {
      channels: [0, 1, 2],
      index: 0,
      texCoord: 0,
      extensions: extensions,
      extras: extras,
    };

    propertyTextureProperty = new PropertyTextureProperty({
      property: property,
      classProperty: classProperty,
      textureReaders: textureReaders,
    });
  });

  function makeProperty(options) {
    const classProperty = MetadataClassProperty.fromJson({
      id: "propertyId",
      property: options.property,
    });
    return new PropertyTextureProperty({
      property: {
        channels: options.channels,
        index: 0,
        texCoord: 0,
      },
      classProperty: classProperty,
      textureReaders: textureReaders,
    });
  }

  it("creates property texture property", function () {
    expect(propertyTextureProperty.extras).toBe(extras);
    expect(propertyTextureProperty.extensions).toBe(extensions);
    expect(propertyTextureProperty.classProperty).toBe(classProperty);

    // prettier-ignore
    const expectedTransform = new Matrix3(
      0.1, 0.0, 0.5,
      0.0, 0.2, 0.5,
      0.0, 0.0, 1.0
    );

    const modelTextureReader = propertyTextureProperty.textureReader;
    expect(modelTextureReader.texture).toBe(texture);
    expect(modelTextureReader.imageLoader).toBe(imageLoader);
    expect(modelTextureReader.wrapS).toBe(TextureWrap.CLAMP_TO_EDGE);
    expect(modelTextureReader.wrapT).toBe(TextureWrap.MIRRORED_REPEAT);
    expect(modelTextureReader.minFilter).toBe(
      TextureMinificationFilter.NEAREST,
    );
    expect(modelTextureReader.magFilter).toBe(
      TextureMagnificationFilter.LINEAR,
    );
    expect(modelTextureReader.texCoord).toBe(1);
    expect(modelTextureReader.transform).toEqual(expectedTransform);
    expect(modelTextureReader.channels).toBe("rgb");
  });

  it("creates property texture property with default channels", function () {
    const property = makeProperty({
      property: {
        type: "SCALAR",
        componentType: "UINT8",
        normalized: true,
      },
    });
    expect(property.textureReader.channels).toBe("r");
  });

  it("constructor throws without property", function () {
    expect(function () {
      return new PropertyTextureProperty({
        property: undefined,
        classProperty: classProperty,
        textureReaders: {},
      });
    }).toThrowDeveloperError();
  });

  it("constructor throws without classProperty", function () {
    expect(function () {
      return new PropertyTextureProperty({
        property: {},
        classProperty: undefined,
        textureReaders: {},
      });
    }).toThrowDeveloperError();
  });

  it("constructor throws without textureReaders", function () {
    expect(function () {
      return new PropertyTextureProperty({
        property: {},
        classProperty: classProperty,
        textureReaders: undefined,
      });
    }).toThrowDeveloperError();
  });
});
