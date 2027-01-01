import {
  Cartesian3,
  Cartesian4,
  FixedFrameTransforms,
  HeadingPitchRange,
  JulianDate,
  Math as CesiumMath,
  Matrix4,
} from "@cesium/core";
import {
  Axis,
  BufferPoint,
  BufferPointCollection,
  ModelInstanceCollection,
  ModelVectorPrimitive,
  RequestScheduler,
  Resource,
  ResourceCache,
} from "../../index.js";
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

    const maximumRequestsPerServer = RequestScheduler.maximumRequestsPerServer;

    let scene;
    let collection;

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    beforeEach(function () {
      collection = new BufferPointCollection();
    });

    afterEach(function () {
      scene.primitives.removeAll();
      collection.destroy();
      ResourceCache.clearForSpecs();
      RequestScheduler.maximumRequestsPerServer = maximumRequestsPerServer;
      RequestScheduler.throttleRequests = true;
    });

    function addPointsWithDistinctUrls(positions) {
      positions.forEach(function (position, i) {
        collection.add(
          { position, pickObject: { url: `${boxUrl}?id=${i}` } },
          new BufferPoint(),
        );
      });
      return scene.primitives.add(
        new ModelVectorPrimitive({
          collection,
          url: (point) => point.pickObject.url,
        }),
      );
    }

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

    it("picks the pick object of the point a model is drawn at", async function () {
      const pickable = new BufferPointCollection({ allowPicking: true });
      const pickObjectA = { name: "A" };
      const pickObjectB = { name: "B" };
      pickable.add(
        { position: positionA, pickObject: pickObjectA },
        new BufferPoint(),
      );
      pickable.add(
        { position: positionB, pickObject: pickObjectB },
        new BufferPoint(),
      );
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection: pickable, url: boxUrl }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      scene.camera.lookAt(positionA, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect(scene).toPickAndCall(function (result) {
        expect(result).toBe(pickObjectA);
      });

      scene.camera.lookAt(positionB, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect(scene).toPickAndCall(function (result) {
        expect(result).toBe(pickObjectB);
      });

      scene.primitives.remove(primitive);
      pickable.destroy();
    });

    it("does not pick models when the collection does not allow picking", async function () {
      collection.add(
        { position: positionA, pickObject: { name: "A" } },
        new BufferPoint(),
      );
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      scene.camera.lookAt(positionA, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect(scene).toPickAndCall(function (result) {
        expect(result).toBeUndefined();
      });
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

    it("loads no more models at a time than the server has request slots", async function () {
      RequestScheduler.maximumRequestsPerServer = 2;
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.callThrough();
      const primitive = addPointsWithDistinctUrls([
        positionA,
        positionA,
        positionA,
        positionA,
        positionA,
      ]);

      scene.renderForSpecs();
      expect(fromGltfAsync).toHaveBeenCalledTimes(2);

      await pollToPromise(function () {
        scene.renderForSpecs();
        return primitive._renderContext.models.length === 5;
      });
      expect(fromGltfAsync).toHaveBeenCalledTimes(5);
    });

    it("loads every model at once when requests are not throttled", async function () {
      RequestScheduler.maximumRequestsPerServer = 2;
      RequestScheduler.throttleRequests = false;
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.callThrough();
      const primitive = addPointsWithDistinctUrls([
        positionA,
        positionA,
        positionA,
      ]);

      scene.renderForSpecs();
      expect(fromGltfAsync).toHaveBeenCalledTimes(3);

      await pollToPromise(function () {
        scene.renderForSpecs();
        return primitive._renderContext.models.length === 3;
      });
    });

    it("does not compute a server key for data uris", function () {
      const getServerKey = spyOn(
        RequestScheduler,
        "getServerKey",
      ).and.callThrough();
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({
        collection,
        url: "data:model/gltf+json;base64,e30=",
      });

      const batches = Array.from(primitive._createInstances().values());

      expect(batches.length).toBe(1);
      expect(batches[0].serverKey).toBeUndefined();
      expect(getServerKey).not.toHaveBeenCalled();
    });

    it("loads the model nearest to the camera first", async function () {
      RequestScheduler.maximumRequestsPerServer = 1;
      const fromGltfAsync = spyOn(
        ModelInstanceCollection,
        "fromGltfAsync",
      ).and.callThrough();
      addPointsWithDistinctUrls([positionA, positionBetween, positionB]);
      scene.camera.lookAt(positionB, new HeadingPitchRange(0.0, 0.0, 4.0));

      await pollToPromise(function () {
        scene.renderForSpecs();
        return fromGltfAsync.calls.count() > 0;
      });

      expect(fromGltfAsync).toHaveBeenCalledTimes(1);
      expect(fromGltfAsync.calls.argsFor(0)[0].url).toBe(`${boxUrl}?id=2`);
    });

    it("keeps drawing the models when a point without a model changes", async function () {
      collection.add(
        { position: positionA, pickObject: { url: boxUrl } },
        new BufferPoint(),
      );
      const other = collection.add(
        { position: positionB, pickObject: {} },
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
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      other.show = false;
      scene.camera.lookAt(positionA, new HeadingPitchRange(0.0, 0.0, 4.0));
      expect({ scene, time }).notToRender(background);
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

    it("scales each model to the size of its point", async function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = scene.primitives.add(
        new ModelVectorPrimitive({ collection, url: boxUrl, size: 10.0 }),
      );
      await pollToPromise(function () {
        scene.renderForSpecs();
        const models = primitive._renderContext?.models ?? [];
        return models.length === 1 && models[0].ready;
      });

      // The unit box has a bounding radius of about 0.87 before sizing.
      const radius = primitive._renderContext.models[0].boundingSphere.radius;
      expect(radius).toBeGreaterThan(8.0);
    });

    it("does not draw points with a size that is not positive", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({
        collection,
        url: boxUrl,
        size: 0.0,
      });

      expect(primitive._createInstances().size).toBe(0);

      primitive.destroy();
    });

    it("faces east at zero heading", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({ collection, url: boxUrl });

      const [{ instances }] = primitive._createInstances().values();
      const front = Matrix4.getColumn(
        instances[0].modelMatrix,
        0,
        new Cartesian4(),
      );
      const east = Matrix4.getColumn(
        FixedFrameTransforms.eastNorthUpToFixedFrame(positionA),
        0,
        new Cartesian4(),
      );
      expect(front).toEqualEpsilon(east, CesiumMath.EPSILON9);

      primitive.destroy();
    });

    it("applies the pitch and roll of each point", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({
        collection,
        url: boxUrl,
        pitch: CesiumMath.PI_OVER_TWO,
        roll: 0.5,
      });

      const [{ instances }] = primitive._createInstances().values();
      const front = Matrix4.getColumn(
        instances[0].modelMatrix,
        0,
        new Cartesian4(),
      );
      const up = Matrix4.getColumn(
        FixedFrameTransforms.eastNorthUpToFixedFrame(positionA),
        2,
        new Cartesian4(),
      );
      expect(front).toEqualEpsilon(up, CesiumMath.EPSILON9);

      primitive.destroy();
    });

    it("orients each model along its forward direction", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({
        collection,
        url: boxUrl,
        heading: 1.0,
        pitch: 1.0,
        forward: new Cartesian3(0.0, 2.0, 2.0),
      });

      const [{ instances }] = primitive._createInstances().values();
      const front = Cartesian3.normalize(
        Matrix4.multiplyByPointAsVector(
          instances[0].modelMatrix,
          Cartesian3.UNIT_X,
          new Cartesian3(),
        ),
        new Cartesian3(),
      );
      const expected = Cartesian3.normalize(
        Matrix4.multiplyByPointAsVector(
          FixedFrameTransforms.eastNorthUpToFixedFrame(positionA),
          new Cartesian3(0.0, 1.0, 1.0),
          new Cartesian3(),
        ),
        new Cartesian3(),
      );
      expect(front).toEqualEpsilon(expected, CesiumMath.EPSILON9);

      primitive.destroy();
    });

    it("does not draw points whose forward direction is zero", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({
        collection,
        url: boxUrl,
        forward: Cartesian3.ZERO,
      });

      expect(primitive._createInstances().size).toBe(0);

      primitive.destroy();
    });

    it("applies the offset of each point in its local east-north-up frame", function () {
      collection.add({ position: positionA }, new BufferPoint());
      const primitive = new ModelVectorPrimitive({
        collection,
        url: boxUrl,
        heading: 1.0,
        offset: new Cartesian3(0.0, 0.0, 10.0),
      });

      const [{ instances }] = primitive._createInstances().values();
      const translation = Matrix4.getTranslation(
        instances[0].modelMatrix,
        new Cartesian3(),
      );
      const expected = Matrix4.multiplyByPoint(
        FixedFrameTransforms.eastNorthUpToFixedFrame(positionA),
        new Cartesian3(0.0, 0.0, 10.0),
        new Cartesian3(),
      );
      expect(translation).toEqualEpsilon(expected, CesiumMath.EPSILON6);

      primitive.destroy();
    });
  },
  "WebGL",
);
