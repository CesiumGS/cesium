import {
  Ion,
  IonChangeDetectionService,
  IonResource,
  RequestErrorEvent,
  Resource,
} from "../../index.js";

describe("Core/IonChangeDetectionService", function () {
  const assetId = 5994439;
  const reportUrl = `https://assets.example.com/${assetId}/report.json`;
  const paginatedUrl = `https://assets.example.com/${assetId}/paginated/report.json`;
  let service;

  function createService() {
    return new IonChangeDetectionService({
      assetId: assetId,
      resource: new Resource({ url: paginatedUrl }),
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

  it("constructor sets assetId", function () {
    expect(service.assetId).toBe(assetId);
  });

  describe("fromAssetId", function () {
    it("throws when assetId is not a number", async function () {
      await expectAsync(
        IonChangeDetectionService.fromAssetId("1234"),
      ).toBeRejectedWithDeveloperError();
    });

    it("creates a resource for the paginated report alongside the endpoint url", async function () {
      const reportResource = new Resource({ url: reportUrl });
      spyOn(IonResource, "fromAssetId").and.returnValue(
        Promise.resolve(reportResource),
      );

      const result = await IonChangeDetectionService.fromAssetId(assetId, {
        accessToken: "token",
        server: "https://api.example.com/",
      });

      expect(IonResource.fromAssetId).toHaveBeenCalledTimes(1);
      const [calledAssetId, calledOptions] =
        IonResource.fromAssetId.calls.argsFor(0);
      expect(calledAssetId).toBe(assetId);
      expect(calledOptions.accessToken).toBe("token");
      expect(calledOptions.server.getUrlComponent()).toBe(
        "https://api.example.com/",
      );

      expect(result).toBeInstanceOf(IonChangeDetectionService);
      expect(result.assetId).toBe(assetId);
      expect(result._resource.getUrlComponent()).toBe(paginatedUrl);
    });

    it("uses Ion defaults when options are omitted", async function () {
      spyOn(IonResource, "fromAssetId").and.returnValue(
        Promise.resolve(new Resource({ url: reportUrl })),
      );

      await IonChangeDetectionService.fromAssetId(assetId);

      const calledOptions = IonResource.fromAssetId.calls.argsFor(0)[1];
      expect(calledOptions.accessToken).toBe(Ion.defaultAccessToken);
      expect(calledOptions.server.getUrlComponent()).toContain(
        Resource.createIfNeeded(Ion.defaultServer).getUrlComponent(),
      );
    });

    it("propagates endpoint request errors", async function () {
      const error = new RequestErrorEvent(404, "Not found");
      spyOn(IonResource, "fromAssetId").and.rejectWith(error);

      await expectAsync(
        IonChangeDetectionService.fromAssetId(assetId),
      ).toBeRejectedWith(error);
    });
  });

  describe("listChanges", function () {
    it("requests the first page and adapts changes", async function () {
      const getFetchedResource = mockFetchJson({
        items: [
          { id: 8589934767, operation: "Inserted", ignored: true },
          { id: "42", operation: "Deleted" },
        ],
        next: "report.json?page=2",
      });

      const result = await service.listChanges();

      const resource = getFetchedResource();
      expect(resource.getUrlComponent()).toBe(paginatedUrl);
      expect(resource.queryParameters).toEqual({});
      expect(result).toEqual({
        items: [
          { id: "8589934767", operation: "Inserted" },
          { id: "42", operation: "Deleted" },
        ],
        next: "report.json?page=2",
      });
    });

    it("sends the filter as a query parameter", async function () {
      const getFetchedResource = mockFetchJson({ items: [] });

      await service.listChanges({ filter: "Updated" });

      const resource = getFetchedResource();
      expect(resource.getUrlComponent()).toBe(paginatedUrl);
      expect(resource.queryParameters).toEqual({ filter: "Updated" });
    });

    it("requests the next page relative to the report", async function () {
      const getFetchedResource = mockFetchJson({ items: [] });

      await service.listChanges({ next: "report.json?page=2&filter=Updated" });

      const resource = getFetchedResource();
      expect(resource.getUrlComponent()).toBe(
        `https://assets.example.com/${assetId}/paginated/report.json`,
      );
      expect(resource.queryParameters).toEqual({
        page: "2",
        filter: "Updated",
      });
    });

    it("returns undefined next on the last page", async function () {
      mockFetchJson({ items: [{ id: 1, operation: "Updated" }] });

      const result = await service.listChanges();

      expect(result.next).toBeUndefined();
    });

    it("validates filter", async function () {
      await expectAsync(
        service.listChanges({ filter: "updated" }),
      ).toBeRejectedWithDeveloperError();
      await expectAsync(
        service.listChanges({ filter: "Modified" }),
      ).toBeRejectedWithDeveloperError();
    });

    it("validates next", async function () {
      await expectAsync(
        service.listChanges({ next: 2 }),
      ).toBeRejectedWithDeveloperError();
    });

    it("throws when next and filter are combined", async function () {
      await expectAsync(
        service.listChanges({ next: "report.json?page=2", filter: "Updated" }),
      ).toBeRejectedWithDeveloperError();
    });

    it("propagates request errors", async function () {
      const error = new RequestErrorEvent(404, "Not found");
      spyOn(Resource.prototype, "fetchJson").and.rejectWith(error);

      await expectAsync(service.listChanges()).toBeRejectedWith(error);
    });
  });
});
