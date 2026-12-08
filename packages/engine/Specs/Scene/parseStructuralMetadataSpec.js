import {
  MetadataSchema,
  ModelComponents,
  parseStructuralMetadata,
  TextureWrap,
  TextureMinificationFilter,
} from "../../index.js";
import MetadataTester from "../../../../Specs/MetadataTester.js";

describe(
  "Scene/parseStructuralMetadata",
  function () {
    const propertyTablesSchema = {
      classes: {
        building: {
          properties: {
            name: {
              type: "STRING",
            },
            height: {
              type: "SCALAR",
              componentType: "FLOAT64",
            },
          },
        },
        tree: {
          properties: {
            species: {
              type: "STRING",
            },
          },
        },
      },
    };

    const propertyTexturesSchema = {
      classes: {
        map: {
          properties: {
            color: {
              type: "SCALAR",
              componentType: "UINT8",
              array: true,
              count: 3,
            },
            intensity: {
              type: "SCALAR",
              componentType: "UINT8",
            },
          },
        },
        ortho: {
          properties: {
            vegetation: {
              type: "SCALAR",
              componentType: "UINT8",
              normalized: true,
            },
          },
        },
      },
    };

    const propertyAttributesSchema = {
      classes: {
        points: {
          properties: {
            color: {
              type: "VEC3",
              componentType: "UINT8",
              array: true,
              count: 3,
            },
            intensity: {
              type: "SCALAR",
              componentType: "UINT8",
            },
            pointSize: {
              type: "SCALAR",
              componentTYpe: "FLOAT32",
            },
          },
        },
      },
    };

    it("throws without extension", function () {
      expect(function () {
        return parseStructuralMetadata({
          extension: undefined,
          schema: MetadataSchema.fromJson(propertyTablesSchema),
        });
      }).toThrowDeveloperError();
    });

    it("throws without schema", function () {
      expect(function () {
        return parseStructuralMetadata({
          extension: {},
          schema: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("parses extension with default values", function () {
      const metadata = parseStructuralMetadata({
        extension: {},
        schema: MetadataSchema.fromJson(propertyTablesSchema),
      });

      expect(metadata.schema).toBeDefined();
      expect(metadata.statistics).toBeUndefined();
      expect(metadata.extras).toBeUndefined();
      expect(metadata.extensions).toBeUndefined();
    });

    it("parses extension with property tables", function () {
      if (!MetadataTester.isSupported()) {
        return;
      }

      const propertyTableResults = MetadataTester.createPropertyTables({
        schema: propertyTablesSchema,
        propertyTables: [
          {
            name: "Buildings",
            class: "building",
            properties: {
              name: ["Building A", "Building B", "Building C"],
              height: [10.0, 20.0, 30.0],
            },
          },
          {
            name: "Trees",
            class: "tree",
            properties: {
              species: ["Oak", "Pine"],
            },
          },
        ],
      });

      const extension = {
        schema: propertyTablesSchema,
        propertyTables: propertyTableResults.propertyTables,
      };

      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: MetadataSchema.fromJson(propertyTablesSchema),
        bufferViews: propertyTableResults.bufferViews,
      });

      const buildingClass = metadata.schema.classes.building;
      const treeClass = metadata.schema.classes.tree;

      expect(buildingClass.id).toBe("building");
      expect(treeClass.id).toBe("tree");

      const buildingsTable = metadata.getPropertyTable(0);
      const treesTable = metadata.getPropertyTable(1);

      expect(buildingsTable.count).toBe(3);
      expect(buildingsTable.id).toBe(0);
      expect(buildingsTable.name).toBe("Buildings");
      expect(buildingsTable.class).toBe(buildingClass);
      expect(buildingsTable.getPropertyIds().length).toBe(2);
      expect(buildingsTable.getProperty(0, "name")).toBe("Building A");
      expect(buildingsTable.getProperty(1, "name")).toBe("Building B");
      expect(buildingsTable.getProperty(2, "name")).toBe("Building C");
      expect(buildingsTable.getProperty(0, "height")).toBe(10.0);
      expect(buildingsTable.getProperty(1, "height")).toBe(20.0);
      expect(buildingsTable.getProperty(2, "height")).toBe(30.0);

      expect(treesTable.count).toBe(2);
      expect(treesTable.id).toBe(1);
      expect(treesTable.name).toBe("Trees");
      expect(treesTable.class).toBe(treeClass);
      expect(treesTable.getPropertyIds().length).toBe(1);
      expect(treesTable.getProperty(0, "species")).toBe("Oak");
      expect(treesTable.getProperty(1, "species")).toBe("Pine");

      metadata.destroy();
    });

    it("parses extension with property textures", function () {
      const textureReader0 = new ModelComponents.TextureReader();
      textureReader0.imageLoader = {};
      textureReader0.wrapS = TextureWrap.CLAMP_TO_EDGE;
      textureReader0.minFilter = TextureMinificationFilter.NEAREST;
      const textureReader1 = new ModelComponents.TextureReader();
      textureReader1.imageLoader = {};

      const textureReaders = {
        0: textureReader0,
        1: textureReader1,
      };

      const extension = {
        schema: propertyTexturesSchema,
        propertyTextures: [
          {
            name: "Map",
            class: "map",
            properties: {
              color: {
                index: 0,
                texCoord: 0,
                channels: [0, 1, 2],
              },
              intensity: {
                index: 0,
                texCoord: 0,
                channels: [3],
              },
            },
          },
          {
            name: "Ortho",
            class: "ortho",
            properties: {
              vegetation: {
                index: 1,
                texCoord: 1,
                channels: [0],
              },
            },
          },
        ],
      };

      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: MetadataSchema.fromJson(propertyTexturesSchema),
        textureReaders: textureReaders,
      });

      const mapClass = metadata.schema.classes.map;
      const orthoClass = metadata.schema.classes.ortho;

      expect(mapClass.id).toBe("map");
      expect(orthoClass.id).toBe("ortho");

      const mapTexture = metadata.getPropertyTexture(0);
      const orthoTexture = metadata.getPropertyTexture(1);

      expect(mapTexture.class).toBe(mapClass);
      expect(mapTexture.id).toBe(0);
      expect(mapTexture.name).toBe("Map");
      expect(orthoTexture.class).toBe(orthoClass);
      expect(orthoTexture.id).toBe(1);
      expect(orthoTexture.name).toBe("Ortho");

      // Each property's texture reader takes the image and sampler of its texture
      const colorReader = mapTexture.getProperty("color").textureReader;
      expect(colorReader.imageLoader).toBe(textureReader0.imageLoader);
      expect(colorReader.wrapS).toBe(TextureWrap.CLAMP_TO_EDGE);
      expect(colorReader.minFilter).toBe(TextureMinificationFilter.NEAREST);
      expect(colorReader.channels).toBe("rgb");
      const vegetationReader =
        orthoTexture.getProperty("vegetation").textureReader;
      expect(vegetationReader.imageLoader).toBe(textureReader1.imageLoader);
      expect(vegetationReader.texCoord).toBe(1);
    });

    it("parses property tables with their GPU-compatible properties", function () {
      const schemaJson = {
        classes: {
          feature: {
            properties: {
              a: { type: "SCALAR", componentType: "INT32" },
              name: { type: "STRING" },
            },
          },
        },
      };

      const extension = {
        propertyTables: [
          {
            name: "Features",
            class: "feature",
            count: 2,
            properties: {
              a: { values: 0 },
            },
          },
        ],
      };

      const bufferViews = {
        0: new Uint8Array([1, 0, 0, 0, 2, 0, 0, 0]),
      };

      const schema = MetadataSchema.fromJson(schemaJson);
      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: schema,
        bufferViews: bufferViews,
      });

      const gpuCompatibleProperties =
        metadata.getPropertyTable(0).gpuCompatibleProperties;
      expect(gpuCompatibleProperties.length).toBe(1);
      expect(gpuCompatibleProperties[0].view).toEqual(bufferViews[0]);
      expect(gpuCompatibleProperties[0].classProperty).toBe(
        schema.classes.feature.properties.a,
      );
      expect(metadata.getPropertyTable(0).texture).toBeUndefined();
    });

    it("parses extension with property attributes", function () {
      const extension = {
        schema: propertyAttributesSchema,
        propertyAttributes: [
          {
            class: "points",
            name: "Points",
            properties: {
              color: {
                attribute: "_COLOR",
              },
              intensity: {
                attribute: "_INTENSITY",
              },
              pointSize: {
                attribute: "_POINT_SIZE",
              },
            },
          },
        ],
      };

      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: MetadataSchema.fromJson(propertyAttributesSchema),
      });

      const pointsClass = metadata.schema.classes.points;
      expect(pointsClass.id).toBe("points");

      const propertyAttribute = metadata.getPropertyAttribute(0);
      expect(propertyAttribute.id).toBe(0);
      expect(propertyAttribute.name).toBe("Points");
      expect(propertyAttribute.class).toBe(pointsClass);
      expect(propertyAttribute.getProperty("color").attribute).toBe("_COLOR");
      expect(propertyAttribute.getProperty("intensity").attribute).toBe(
        "_INTENSITY",
      );
      expect(propertyAttribute.getProperty("pointSize").attribute).toBe(
        "_POINT_SIZE",
      );
    });

    it("parses extension with statistics", function () {
      const statistics = {
        classes: {
          tree: {
            count: 100,
            properties: {
              height: {
                min: 10.0,
                max: 20.0,
              },
            },
          },
        },
      };
      const extension = {
        statistics: statistics,
      };
      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: MetadataSchema.fromJson(propertyTexturesSchema),
      });
      expect(metadata.statistics).toBe(statistics);
    });

    it("parses extension with extras", function () {
      const extras = {
        description: "Extra",
      };
      const extension = {
        extras: extras,
      };
      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: MetadataSchema.fromJson(propertyTexturesSchema),
      });
      expect(metadata.extras).toBe(extras);
    });

    it("parses extension with extensions", function () {
      const extensions = {
        EXT_other_extension: {},
      };
      const extension = {
        extensions: extensions,
      };
      const metadata = parseStructuralMetadata({
        extension: extension,
        schema: MetadataSchema.fromJson(propertyTexturesSchema),
      });

      expect(metadata.extensions).toBe(extensions);
    });

    it("throws an error if a property's buffer view is shorter than the number of features", function () {
      const schemaJson = {
        classes: {
          feature: {
            properties: {
              a: { type: "SCALAR", componentType: "UINT8" },
            },
          },
        },
      };

      const extension = {
        propertyTables: [
          {
            name: "BadLengths",
            class: "feature",
            count: 2, // expects 2 elements
            properties: {
              a: { values: 0 },
            },
          },
        ],
      };

      const bufferViews = {
        0: new Uint8Array([7]), // only 1 element -> should throw
      };

      expect(function () {
        parseStructuralMetadata({
          extension: extension,
          schema: MetadataSchema.fromJson(schemaJson),
          bufferViews: bufferViews,
        });
      }).toThrowError();
    });

    it("throws a DeveloperError when property table count is 0", function () {
      const schemaJson = {
        classes: {
          feature: {
            properties: {
              a: { type: "SCALAR", componentType: "UINT8" },
            },
          },
        },
      };

      const extension = {
        propertyTables: [
          {
            name: "Empty",
            class: "feature",
            count: 0,
            properties: {
              a: { values: 0 },
            },
          },
        ],
      };

      const bufferViews = {
        0: new Uint8Array([]),
      };

      // MetadataTable enforces count > 0 as a DeveloperError.
      expect(function () {
        parseStructuralMetadata({
          extension: extension,
          schema: MetadataSchema.fromJson(schemaJson),
          bufferViews: bufferViews,
        });
      }).toThrowDeveloperError();
    });
  },
  "WebGL",
);
