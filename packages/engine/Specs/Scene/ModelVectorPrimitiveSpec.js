import { Cartesian3, HeadingPitchRange, JulianDate } from "@cesium/core";
import {
  Axis,
  BufferPoint,
  BufferPointCollection,
  ModelInstanceCollection,
  ModelVectorPrimitive,
  Resource,
  ResourceCache,
} from "../../index.js";
import RequestScheduler from "../../Source/Core/RequestScheduler.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";

describe(
  "Scene/ModelVectorPrimitive",
  function () {
    const boxUrl = "./Data/Models/glTF-2.0/Box/glTF/Box.gltf";
    const boxWithOffsetUrl =
      "./Data/Models/glTF-2.0/BoxWithOffset/glTF/BoxWithOffset.gltf";

    const time = JulianDate.fromDate(new Date("January 1, 2014 12:00:00 UTC"));
    const background = [0, 0, 0, 255];

    const positionA = Cartesian3.fromDegrees(-75.59777, 40.03883, 0.0);
    const positionB = Cartesian3.fromDegrees(-75.59677, 40.03883, 0.0);
    const positionBetween = Cartesian3.fromDegrees(-75.59727, 40.03883, 0.0);

    let scene;
    let collection;
    let throttleRequests;
    let maximumRequestsPerServer;

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    beforeEach(function () {
      collection = new BufferPointCollection();
      throttleRequests = RequestScheduler.throttleRequests;
      maximumRequestsPerServer = RequestScheduler.maximumRequestsPerServer;
    });

    afterEach(function () {
      scene.primitives.removeAll();
      collection.destroy();
      ResourceCache.clearForSpecs();
      RequestScheduler.throttleRequests = throttleRequests;
      RequestScheduler.maximumRequestsPerServer = maximumRequestsPerServer;
    });

    it("throws without a collection", function () {
      expect(() => new ModelVectorPrimitive({})).toThrowDeveloperError();
    });

    it("has default values", function () {
      const primitive = new ModelVectorPrimitive({ collection, url: boxUrl });

      expect(primitive.collection).toBe(collection);
      expect(primitive.url).toBe(boxUrl);
      expect(primitive.scale).toBe(1.0);
      expect(primitive.heading).toBe(0.0);
      expect(primitive.filter).toBeUndefined();
      expect(primitive.show).toBe(true);

      primitive.destroy();
    });

    it("draws a model at each point", async function () {
      collection.add({ position: positionA }, new BufferPoint());
      collection.add({ position: positionB }, new BufferPoint());
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      scene.camera.lookAt(positionA, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect({ scene, time }).notToRender(background);

      scene.camera.lookAt(positionB, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect({ scene, time }).notToRender(background);

      scene.camera.lookAt(
        positionBetween,
        new HeadingPitchRange(0.0, 0.0, 4.0),
      );
      expect({ scene, time }).toRender(background);
    });

    it("draws the points of each url with one model instance collection", async function () {
      collection.add(
        { position: positionA, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionBetween, pickObject: { url: boxWithOffsetUrl } },
        new BufferPoint(),
      );
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
        }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        return primitive._renderContext?.models.length === 2;
      });

      const models = primitive._renderContext.models;
      expect(models.every((m) => m instanceof ModelInstanceCollection)).toBe(
        true,
      );
      expect(models.map((m) => m.length).sort()).toEqual([1, 2]);
    });

    it("queues model loads when server request slots are unavailable", function () {
      collection.add(
        { position: positionA, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: boxWithOffsetUrl } },
        new BufferPoint(),
      );
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.callThrough();
      RequestScheduler.throttleRequests = true;
      RequestScheduler.maximumRequestsPerServer = 0;

      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
        }),
      );
      scene.renderForSpecs();

      expect(fromGltfAsync).not.toHaveBeenCalled();
      expect(primitive._renderContext.queue.length).toBe(2);

      const renderContext = primitive._renderContext;
      scene.primitives.remove(primitive);
      expect(renderContext.queue.length).toBe(0);
    });

    it("starts the nearest queued model first and respects available slots", function () {
      const cameraPosition = Cartesian3.clone(scene.camera.positionWC);
      const farPosition = Cartesian3.add(
        cameraPosition,
        new Cartesian3(1000.0, 0.0, 0.0),
        new Cartesian3(),
      );
      collection.add(
        {
          position: farPosition,
          pickObject: { url: "https://example.com/far.gltf" },
        },
        new BufferPoint(),
      );
      collection.add(
        {
          position: cameraPosition,
          pickObject: { url: "https://example.com/near.gltf" },
        },
        new BufferPoint(),
      );
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.returnValue(new Promise(() => {}));
      spyOn(RequestScheduler, "serverHasOpenSlots").and.returnValues(
        true,
        false,
      );
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
        }),
      );

      scene.renderForSpecs();

      expect(fromGltfAsync.calls.count()).toBe(1);
      expect(fromGltfAsync.calls.mostRecent().args[0].url).toBe(
        "https://example.com/near.gltf",
      );
      expect(primitive._renderContext.queue.length).toBe(1);
    });

    it("starts every model load immediately when throttling is disabled", function () {
      collection.add(
        { position: positionA, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: boxWithOffsetUrl } },
        new BufferPoint(),
      );
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.callThrough();
      RequestScheduler.throttleRequests = false;

      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
        }),
      );
      scene.renderForSpecs();

      expect(fromGltfAsync.calls.count()).toBe(2);
      expect(primitive._renderContext.queue.length).toBe(0);
    });

    it("starts previously queued model loads when throttling is disabled", function () {
      collection.add(
        { position: positionA, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: boxWithOffsetUrl } },
        new BufferPoint(),
      );
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.returnValue(new Promise(() => {}));
      RequestScheduler.maximumRequestsPerServer = 0;
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
        }),
      );

      scene.renderForSpecs();
      expect(fromGltfAsync).not.toHaveBeenCalled();
      expect(primitive._renderContext.queue.length).toBe(2);

      RequestScheduler.throttleRequests = false;
      scene.renderForSpecs();

      expect(fromGltfAsync.calls.count()).toBe(2);
      expect(primitive._renderContext.queue.length).toBe(0);
    });

    it("does not draw points without a url, hidden points, or filtered points", async function () {
      collection.add(
        { position: positionA, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: undefined } },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: boxUrl }, show: false },
        new BufferPoint(),
      );
      collection.add(
        { position: positionB, pickObject: { url: boxUrl, skip: true } },
        new BufferPoint(),
      );
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
          filter: (point) => !point.pickObject.skip,
        }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        return primitive._renderContext?.models.length === 1;
      });

      expect(primitive._renderContext.models[0].length).toBe(1);
    });

    it("uses the glTF axes of the tileset for models of tile features", function () {
      collection.add(
        {
          position: positionA,
          pickObject: {
            content: {
              tileset: { _modelUpAxis: Axis.Z, _modelForwardAxis: Axis.X },
            },
          },
        },
        new BufferPoint(),
      );
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.callThrough();
      scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl }),
      );

      scene.renderForSpecs();

      expect(fromGltfAsync).toHaveBeenCalledWith(
        jasmine.objectContaining({
          upAxis: Axis.Z,
          forwardAxis: Axis.X,
        }),
      );
    });

    it("resolves a relative url against the tile content of the point's feature", async function () {
      collection.add(
        {
          position: positionA,
          pickObject: {
            content: {
              _resource: new Resource({
                url: "./Data/Models/glTF-2.0/Box/glTF/content.geojson",
              }),
            },
          },
        },
        new BufferPoint(),
      );
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: "Box.gltf" }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      scene.camera.lookAt(positionA, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect({ scene, time }).notToRender(background);
    });

    it("does not draw points with a scale that is not positive", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl, scale: 0.0 }),
      );

      scene.renderForSpecs();

      expect(primitive._renderContext.models.length).toBe(0);
    });

    it("loads the models again after a point moves", async function () {
      const point = collection.add({ position: positionA }, new BufferPoint());
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });
      const first = primitive._renderContext.models[0];

      point.setPosition(positionB);
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext.models;
        return models.length === 1 && models[0] !== first && models[0].ready;
      });

      expect(first.isDestroyed()).toBe(true);
      scene.camera.lookAt(positionB, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect({ scene, time }).notToRender(background);
      scene.camera.lookAt(positionA, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect({ scene, time }).toRender(background);
    });

    it("applies the scale of each point", async function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl, scale: 10.0 }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      // The unit box has a bounding radius of about 0.87 before scaling.
      const radius = primitive._renderContext.models[0].boundingSphere.radius;
      expect(radius).toBeGreaterThan(8.0);
    });

    it("destroys its models when it is destroyed", async function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });
      const model = primitive._renderContext.models[0];

      scene.primitives.remove(primitive);

      expect(model.isDestroyed()).toBe(true);
    });
  },
  "WebGL",
);
