import { BoundingSphere, Cartesian3 } from "@cesium/core";
import {
  Cesium3DTileBatchTable,
  Cesium3DTileFeature,
  ElementService,
  IonAssetElementService,
  RequestErrorEvent,
  Resource,
} from "../../index.js";

describe("Scene/IonAssetElementService", function () {
  const assetId = 1234;
  let service;

  function createService() {
    return new IonAssetElementService({
      assetId: assetId,
      resource: new Resource({
        url: `https://example.com/v1/assets/${assetId}/`,
      }),
    });
  }

  function mockFetchJson(response) {
    let fetchedResource;
    spyOn(Resource.prototype, "fetchJson").and.callFake(function () {
      fetchedResource = this;
      return Promise.resolve(response);
    });
    return function () {
      return fetchedResource;
    };
  }

  beforeEach(function () {
    service = createService();
  });

  it("conforms to ElementService interface", function () {
    for (const name of Object.getOwnPropertyNames(ElementService.prototype)) {
      if (name === "constructor") {
        continue;
      }
      expect(typeof IonAssetElementService.prototype[name]).toBe("function");
      expect(IonAssetElementService.prototype[name]).not.toBe(
        ElementService.prototype[name],
      );
    }
    expect(service).toBeInstanceOf(ElementService);
  });

  it("fromAssetId creates resources for versioned and unversioned endpoints", function () {
    const result = IonAssetElementService.fromAssetId(assetId, {
      server: "https://example.com/",
      accessToken: "token",
    });

    expect(result.assetId).toBe(assetId);
    expect(result._resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/`,
    );
    expect(result._resource.queryParameters.access_token).toBe("token");
  });

  it("fromAssetId throws when assetId is not a number", function () {
    expect(function () {
      IonAssetElementService.fromAssetId("1234");
    }).toThrowDeveloperError();
  });

  it("getElementId returns a decimal string", function () {
    const content = {
      tileset: {
        statistics: {
          texturesByteLength: 0,
        },
      },
    };
    content.batchTable = new Cesium3DTileBatchTable(content, 1, {
      element: [8589934767n],
    });
    const feature = new Cesium3DTileFeature(content, 0);

    expect(IonAssetElementService.getElementId(feature)).toBe("8589934767");
    expect(IonAssetElementService.getElementId(undefined)).toBeUndefined();
    expect(IonAssetElementService.getElementId({})).toBeUndefined();

    content.batchTable.destroy();
  });

  it("getBoundingSphere converts an element location", function () {
    const element = {
      location: {
        center: {
          longitude: -75.0,
          latitude: 40.0,
          height: 100.0,
        },
        radius: 25.0,
      },
    };

    const result = IonAssetElementService.getBoundingSphere(element);
    expect(result).toBeInstanceOf(BoundingSphere);
    expect(result.center).toEqual(Cartesian3.fromDegrees(-75.0, 40.0, 100.0));
    expect(result.radius).toBe(25.0);
  });

  it("getBoundingSphere returns undefined for an invalid location", function () {
    expect(IonAssetElementService.getBoundingSphere({})).toBeUndefined();
    expect(
      IonAssetElementService.getBoundingSphere({
        location: {
          center: { longitude: 0.0, latitude: 0.0 },
          radius: -1.0,
        },
      }),
    ).toBeUndefined();
  });

  it("listElements sends query options and adapts elements", async function () {
    const getFetchedResource = mockFetchJson({
      items: [
        {
          id: 8589934767,
          label: "Wall",
          properties: {
            Height: {
              value: 3.5,
              displayValue: "3.5 m",
              units: "m",
              ignored: true,
            },
          },
          location: {
            center: { longitude: 1.0, latitude: 2.0, height: 3.0 },
            radius: 4.0,
          },
        },
      ],
      total: 10,
      continuationToken: "next",
    });

    const result = await service.listElements({
      top: 5,
      continuationToken: "current",
      filter: { Category: "Wall" },
    });

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements`,
    );
    expect(resource.queryParameters).toEqual({
      top: 5,
      continuationToken: "current",
      filter: JSON.stringify({ Category: "Wall" }),
    });
    expect(result).toEqual({
      items: [
        {
          id: "8589934767",
          label: "Wall",
          properties: {
            Height: {
              value: 3.5,
              displayValue: "3.5 m",
              units: "m",
            },
          },
          location: {
            center: { longitude: 1.0, latitude: 2.0, height: 3.0 },
            radius: 4.0,
          },
        },
      ],
      total: 10,
      continuationToken: "next",
    });
  });

  it("listElements converts null pagination fields to undefined", async function () {
    mockFetchJson({
      items: [],
      total: null,
      continuationToken: null,
    });

    const result = await service.listElements();

    expect(result).toEqual({
      items: [],
      total: undefined,
      continuationToken: undefined,
    });
  });

  it("listElements validates pagination options", async function () {
    await expectAsync(
      service.listElements({ top: 0 }),
    ).toBeRejectedWithDeveloperError();
    await expectAsync(
      service.listElements({ continuationToken: 1 }),
    ).toBeRejectedWithDeveloperError();
  });

  it("listElements sends includeProperties and adapts selected properties", async function () {
    const getFetchedResource = mockFetchJson({
      items: [
        {
          id: "8796093022212",
          label: "Exterior Wall",
          properties: {
            "Dimensions.Height": {
              displayValue: "3.5 m",
              value: 3.5,
              units: "Units:M",
            },
            "Category.Name": {
              displayValue: null,
              value: null,
              units: null,
            },
          },
        },
        { id: "8796093022213", label: null, properties: {} },
      ],
      total: 2,
    });

    const result = await service.listElements({
      includeProperties: ["Category.Name", "Dimensions.Height"],
    });

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements`,
    );
    expect(resource.queryParameters).toEqual({
      top: 100,
      includeProperties: JSON.stringify(["Category.Name", "Dimensions.Height"]),
    });
    expect(result).toEqual({
      items: [
        {
          id: "8796093022212",
          label: "Exterior Wall",
          properties: {
            "Dimensions.Height": {
              displayValue: "3.5 m",
              value: 3.5,
              units: "Units:M",
            },
            "Category.Name": {
              displayValue: undefined,
              value: null,
              units: undefined,
            },
          },
        },
        { id: "8796093022213", label: undefined, properties: {} },
      ],
      total: 2,
      continuationToken: undefined,
    });
  });

  it("listElements omits includeProperties when given an empty array", async function () {
    const getFetchedResource = mockFetchJson({
      items: [],
      total: 0,
    });

    await service.listElements({
      includeProperties: [],
    });

    const resource = getFetchedResource();
    expect(resource.queryParameters).toEqual({
      top: 100,
    });
    expect(resource.queryParameters.includeProperties).toBeUndefined();
  });

  it("listElements validates includeProperties", async function () {
    await expectAsync(
      service.listElements({ includeProperties: "Dimensions.Height" }),
    ).toBeRejectedWithDeveloperError();
    await expectAsync(
      service.listElements({ includeProperties: [1] }),
    ).toBeRejectedWithDeveloperError();
  });

  it("getElement requests and adapts one element", async function () {
    const getFetchedResource = mockFetchJson({ id: 42, label: "Door" });

    const result = await service.getElement("42");

    expect(getFetchedResource().getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements/42`,
    );
    expect(result).toEqual({ id: "42", label: "Door" });
  });

  it("aggregate requests and adapts statistics", async function () {
    const getFetchedResource = mockFetchJson({
      aggregations: [
        {
          key: "Height",
          count: 2,
          min: 1,
          max: 3,
          avg: 2,
          sum: 4,
          ignored: true,
        },
      ],
      total: 2,
    });

    const result = await service.aggregate({
      propertyKeys: ["Height"],
      filter: { Category: "Wall" },
    });

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements/aggregate`,
    );
    expect(resource.queryParameters).toEqual({
      aggregations: '["Height"]',
      filter: JSON.stringify({ Category: "Wall" }),
    });
    expect(result).toEqual({
      aggregations: [
        {
          propertyKey: "Height",
          count: 2,
          min: 1,
          max: 3,
          avg: 2,
          sum: 4,
        },
      ],
      total: 2,
    });
  });

  it("aggregate accepts propertyKey in the response", async function () {
    mockFetchJson({
      aggregations: [
        {
          propertyKey: "Height",
          count: 2,
          min: 1,
          max: 3,
          avg: 2,
          sum: 4,
        },
      ],
      total: 2,
    });

    const result = await service.aggregate({
      propertyKeys: ["Height"],
    });

    expect(result).toEqual({
      aggregations: [
        {
          propertyKey: "Height",
          count: 2,
          min: 1,
          max: 3,
          avg: 2,
          sum: 4,
        },
      ],
      total: 2,
    });
  });

  it("aggregate converts null statistics to undefined", async function () {
    mockFetchJson({
      aggregations: [
        { key: "Height", count: 0, min: null, max: null, avg: null, sum: 0 },
      ],
      total: null,
    });

    const result = await service.aggregate({ propertyKeys: ["Height"] });

    expect(result).toEqual({
      aggregations: [
        {
          propertyKey: "Height",
          count: 0,
          min: undefined,
          max: undefined,
          avg: undefined,
          sum: 0,
        },
      ],
      total: undefined,
    });
  });

  it("aggregate validates propertyKeys", async function () {
    await expectAsync(service.aggregate()).toBeRejectedWithDeveloperError();
    await expectAsync(
      service.aggregate({ propertyKeys: [] }),
    ).toBeRejectedWithDeveloperError();
    await expectAsync(
      service.aggregate({ propertyKeys: [1] }),
    ).toBeRejectedWithDeveloperError();
  });

  it("getPropertyIndexStatus requests and adapts the status", async function () {
    const getFetchedResource = mockFetchJson({
      status: "Completed",
      requestedAt: "2025-01-15T12:30:00.000Z",
      updatedAt: "2025-01-15T12:35:00.000Z",
      ignored: true,
    });

    const result = await service.getPropertyIndexStatus();

    expect(getFetchedResource().getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements/property-index`,
    );
    expect(result).toEqual({
      status: "Completed",
      requestedAt: "2025-01-15T12:30:00.000Z",
      updatedAt: "2025-01-15T12:35:00.000Z",
    });
  });

  it("getElementTreeChildren requests and adapts nodes", async function () {
    const getFetchedResource = mockFetchJson({
      nodes: [
        {
          key: "node-key",
          label: "Model",
          hasChildren: true,
          id: 7,
          kind: "model",
          ignored: true,
        },
        {
          key: "null-metadata-node-key",
          label: null,
          hasChildren: false,
          id: 8,
          kind: null,
        },
      ],
    });

    const result = await service.getElementTreeChildren({
      nodeKey: "parent-key",
    });

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/tree/children`,
    );
    expect(resource.queryParameters).toEqual({ nodeKey: "parent-key" });
    expect(result).toEqual({
      nodes: [
        {
          key: "node-key",
          label: "Model",
          hasChildren: true,
          id: "7",
          kind: "model",
        },
        {
          key: "null-metadata-node-key",
          label: undefined,
          hasChildren: false,
          id: "8",
          kind: undefined,
        },
      ],
    });
  });

  it("getElementTreeParents requests and adapts the path", async function () {
    const getFetchedResource = mockFetchJson({
      path: [
        {
          kind: "subject",
          id: 1,
          label: "Building",
          key: "subject-key",
          hasChildren: true,
          ignored: true,
        },
        {
          kind: "element",
          id: 8589934767,
          label: null,
          key: "element-key",
          hasChildren: false,
        },
      ],
    });

    const result = await service.getElementTreeParents("8589934767");

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/tree/parents`,
    );
    expect(resource.queryParameters).toEqual({ elementId: "8589934767" });
    expect(result).toEqual({
      path: [
        {
          kind: "subject",
          id: "1",
          label: "Building",
          key: "subject-key",
          hasChildren: true,
        },
        {
          kind: "element",
          id: "8589934767",
          label: undefined,
          key: "element-key",
          hasChildren: false,
        },
      ],
    });
  });

  it("listProperties requests and adapts a page", async function () {
    const getFetchedResource = mockFetchJson({
      items: [{ propertyKey: "Height", type: "number", ignored: true }],
      total: 1,
      continuationToken: "next",
    });

    const result = await service.listProperties({
      top: 10,
      continuationToken: "current",
    });

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements/properties`,
    );
    expect(resource.queryParameters).toEqual({
      top: 10,
      continuationToken: "current",
    });
    expect(result).toEqual({
      items: [{ propertyKey: "Height", type: "number" }],
      total: 1,
      continuationToken: "next",
    });
  });

  it("listPropertyValues requests and adapts a page", async function () {
    const getFetchedResource = mockFetchJson({
      items: [
        {
          value: 2.5,
          displayValue: "2.5 m",
          units: "Units:M",
          type: "number",
          ignored: true,
        },
      ],
      continuationToken: "next",
    });

    const result = await service.listPropertyValues({
      propertyKey: "Dimensions.Height",
      type: "number",
      top: 5,
      continuationToken: "current",
    });

    const resource = getFetchedResource();
    expect(resource.getUrlComponent(false)).toBe(
      `https://example.com/v1/assets/${assetId}/elements/properties/values`,
    );
    expect(resource.queryParameters).toEqual({
      propertyKey: "Dimensions.Height",
      type: "number",
      top: 5,
      continuationToken: "current",
    });
    expect(result).toEqual({
      items: [
        {
          value: 2.5,
          displayValue: "2.5 m",
          units: "Units:M",
        },
      ],
      continuationToken: "next",
    });
  });

  it("listPropertyValues converts null units and continuationToken to undefined", async function () {
    mockFetchJson({
      items: [
        {
          value: "Wall",
          displayValue: "Wall",
          units: null,
          type: "string",
        },
      ],
      continuationToken: null,
    });

    const result = await service.listPropertyValues({
      propertyKey: "Category.Name",
      type: "string",
    });

    expect(result.items[0].units).toBeUndefined();
    expect(result.continuationToken).toBeUndefined();
  });

  it("propagates request errors", async function () {
    const error = new RequestErrorEvent(404, "Not found");
    spyOn(Resource.prototype, "fetchJson").and.rejectWith(error);

    await expectAsync(service.getElement("missing")).toBeRejectedWith(error);
  });
});
