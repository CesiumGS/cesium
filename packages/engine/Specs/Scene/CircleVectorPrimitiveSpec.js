import { Cartesian3, Color } from "@cesium/core";
import {
  BlendOption,
  BufferPoint,
  BufferPointCollection,
  BufferPointMaterial,
  Camera,
  CircleVectorPrimitive,
  SceneMode,
} from "../../index.js";
import createScene from "../../../../Specs/createScene.js";

describe(
  "Scene/CircleVectorPrimitive",
  () => {
    let scene;
    let collection;

    const position = new Cartesian3(0, -1000, 0);

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    beforeEach(function () {
      scene.mode = SceneMode.SCENE3D;
      scene.camera = new Camera(scene);
      collection = new BufferPointCollection({ allowPicking: true });
    });

    afterEach(function () {
      scene.primitives.removeAll();
      collection.destroy();
    });

    it("throws without a collection", function () {
      expect(() => new CircleVectorPrimitive({})).toThrowDeveloperError();
    });

    it("renders points with the primitive color", function () {
      const material = new BufferPointMaterial({ color: Color.RED, size: 8 });
      collection.add({ position, material }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.LIME }),
      );

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("renders points after the primitive color changes", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.LIME }),
      );
      expect(scene).toRender([0, 255, 0, 255]);

      primitive.color = Color.BLUE;
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("renders the outline color", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          radius: 0.0,
          color: Color.RED,
          outlineColor: Color.BLUE,
          outlineWidth: 4.0,
        }),
      );

      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("renders translucent points", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: Color.RED.withAlpha(0.6),
        }),
      );

      expect(scene).toRender([153, 0, 0, 255]);
    });

    it("renders points after their alpha changes", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: Color.RED.withAlpha(0.6),
        }),
      );
      expect(scene).toRender([153, 0, 0, 255]);

      primitive.color = Color.RED;
      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("renders points with a forced blend option", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: Color.RED.withAlpha(0.6),
        }),
      );
      primitive._blendOption = BlendOption.OPAQUE;
      expect(scene).toRender([255, 0, 0, 255]);

      primitive._blendOption = BlendOption.TRANSLUCENT;
      expect(scene).toRender([153, 0, 0, 255]);
    });

    it("does not render if primitive.show = false", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({ collection, show: false }),
      );

      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("does not render if point.show = false", function () {
      const point = collection.add({ position }, new BufferPoint());

      scene.primitives.add(new CircleVectorPrimitive({ collection }));
      expect(scene).toRender([255, 255, 255, 255]);

      point.show = false;
      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("renders one collection with two primitives", function () {
      const point = collection.add({ position }, new BufferPoint());

      const red = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.RED }),
      );
      const blue = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: Color.BLUE,
          show: false,
        }),
      );
      expect(scene).toRender([255, 0, 0, 255]);

      red.show = false;
      blue.show = true;
      expect(scene).toRender([0, 0, 255, 255]);

      point.show = false;
      expect(scene).toRender([0, 0, 0, 255]);

      red.show = true;
      blue.show = false;
      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("draws a primitive with a higher zIndex over a later one", function () {
      if (!scene.logarithmicDepthBuffer) {
        return;
      }
      scene.camera.position = new Cartesian3(10.0, 0.0, 0.0);
      scene.camera.direction = new Cartesian3(-1.0, 0.0, 0.0);
      scene.camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);
      collection.add({ position: Cartesian3.ZERO }, new BufferPoint());

      const red = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.RED }),
      );
      scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.BLUE }),
      );
      expect(scene).toRender([0, 0, 255, 255]);

      red._zIndex = 1;
      expect(scene).toRender([255, 0, 0, 255]);

      red._zIndex = 0;
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("blends translucent primitives independently of zIndex", function () {
      scene.camera.position = new Cartesian3(10.0, 0.0, 0.0);
      scene.camera.direction = new Cartesian3(-1.0, 0.0, 0.0);
      scene.camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);
      collection.add({ position: Cartesian3.ZERO }, new BufferPoint());
      const red = Color.RED.withAlpha(0.5);
      const blue = Color.BLUE.withAlpha(0.5);

      scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: red }),
      );
      scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: blue }),
      );
      let unordered;
      expect(scene).toRenderAndCall((rgba) => {
        unordered = rgba;
      });

      scene.primitives.removeAll();
      const above = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: red }),
      );
      above._zIndex = 1;
      scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: blue }),
      );
      expect(scene).toRender(unordered);
    });

    it("draws a primitive with a higher zIndex over a nearly coincident collection", function () {
      if (!scene.logarithmicDepthBuffer) {
        return;
      }
      scene.camera.position = new Cartesian3(10.0, 0.0, 0.0);
      scene.camera.direction = new Cartesian3(-1.0, 0.0, 0.0);
      scene.camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);
      collection.add({ position: Cartesian3.ZERO }, new BufferPoint());
      // Behind the camera, so the near plane is closer than the visible points.
      collection.add({ position: new Cartesian3(20, 0, 0) }, new BufferPoint());
      const nearer = new BufferPointCollection();
      nearer.add({ position: new Cartesian3(1e-5, 0, 0) }, new BufferPoint());

      const red = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.RED }),
      );
      scene.primitives.add(
        new CircleVectorPrimitive({ collection: nearer, color: Color.BLUE }),
      );
      expect(scene).toRender([0, 0, 255, 255]);

      red._zIndex = 10;
      expect(scene).toRender([255, 0, 0, 255]);

      scene.primitives.removeAll();
      nearer.destroy();
    });

    it("draws a later translucent primitive over an earlier one without OIT", function () {
      const sceneWithoutOIT = createScene({
        orderIndependentTranslucency: false,
      });
      sceneWithoutOIT.camera.position = new Cartesian3(10.0, 0.0, 0.0);
      sceneWithoutOIT.camera.direction = new Cartesian3(-1.0, 0.0, 0.0);
      sceneWithoutOIT.camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);

      collection.add({ position: Cartesian3.ZERO }, new BufferPoint());
      const red = sceneWithoutOIT.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.RED }),
      );
      red._blendOption = BlendOption.TRANSLUCENT;
      const lime = sceneWithoutOIT.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.LIME }),
      );
      lime._blendOption = BlendOption.TRANSLUCENT;

      expect(sceneWithoutOIT).toRender([0, 255, 0, 255]);

      sceneWithoutOIT.destroyForSpecs();
    });

    it("draws opaque and translucent points of one primitive in either order", function () {
      scene.camera.position = new Cartesian3(10.0, 0.0, 0.0);
      scene.camera.direction = new Cartesian3(-1.0, 0.0, 0.0);
      scene.camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);
      const near = new Cartesian3(1.0, 0.0, 0.0);
      const translucentBlue = Color.BLUE.withAlpha(0.5);
      const scratch = new Cartesian3();

      for (const positions of [
        [near, Cartesian3.ZERO],
        [Cartesian3.ZERO, near],
      ]) {
        const points = new BufferPointCollection();
        positions.forEach((p) =>
          points.add({ position: p }, new BufferPoint()),
        );
        let nearColor = Color.RED;
        let farColor = translucentBlue;
        const primitive = scene.primitives.add(
          new CircleVectorPrimitive({
            collection: points,
            color: (point) =>
              point.getPosition(scratch).x > 0.5 ? nearColor : farColor,
          }),
        );
        expect(scene).toRender([255, 0, 0, 255]);

        nearColor = translucentBlue;
        farColor = Color.RED;
        primitive.makeStyleDirty();
        expect(scene).toRenderAndCall(([r, g, b]) => {
          expect(r).toBeCloseTo(128, -1);
          expect(g).toBe(0);
          expect(b).toBeCloseTo(128, -1);
        });

        scene.primitives.removeAll();
        points.destroy();
      }
    });

    it("draws opaque and translucent points of one primitive in either order without OIT", function () {
      const sceneWithoutOIT = createScene({
        orderIndependentTranslucency: false,
      });
      sceneWithoutOIT.camera.position = new Cartesian3(10.0, 0.0, 0.0);
      sceneWithoutOIT.camera.direction = new Cartesian3(-1.0, 0.0, 0.0);
      sceneWithoutOIT.camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);
      const near = new Cartesian3(1.0, 0.0, 0.0);
      const translucentBlue = Color.BLUE.withAlpha(0.5);
      const scratch = new Cartesian3();

      for (const positions of [
        [near, Cartesian3.ZERO],
        [Cartesian3.ZERO, near],
      ]) {
        const points = new BufferPointCollection();
        positions.forEach((p) =>
          points.add({ position: p }, new BufferPoint()),
        );
        let nearColor = Color.RED;
        let farColor = translucentBlue;
        const primitive = sceneWithoutOIT.primitives.add(
          new CircleVectorPrimitive({
            collection: points,
            color: (point) =>
              point.getPosition(scratch).x > 0.5 ? nearColor : farColor,
          }),
        );
        expect(sceneWithoutOIT).toRender([255, 0, 0, 255]);

        nearColor = translucentBlue;
        farColor = Color.RED;
        primitive.makeStyleDirty();
        expect(sceneWithoutOIT).toRenderAndCall(([r, g, b]) => {
          expect(r).toBeCloseTo(128, -1);
          expect(g).toBe(0);
          expect(b).toBeCloseTo(128, -1);
        });

        sceneWithoutOIT.primitives.removeAll();
        points.destroy();
      }

      sceneWithoutOIT.destroyForSpecs();
    });

    it("renders a collection after another primitive is destroyed", function () {
      collection.add({ position }, new BufferPoint());

      const red = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.RED }),
      );
      expect(scene).toRender([255, 0, 0, 255]);

      scene.primitives.remove(red);
      expect(red.isDestroyed()).toBe(true);
      expect(scene).toRender([0, 0, 0, 255]);

      scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: Color.BLUE }),
      );
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("renders points with a color callback", function () {
      collection.add({ position, featureId: 7 }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: (point) => (point.featureId === 7 ? Color.LIME : Color.RED),
        }),
      );

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("renders points with a radius callback", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          radius: () => 0.0,
          color: Color.RED,
          outlineColor: Color.BLUE,
          outlineWidth: 4.0,
        }),
      );
      expect(scene).toRender([0, 0, 255, 255]);

      primitive.radius = () => 4.0;
      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("renders the outline color from callbacks", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          radius: 0.0,
          color: Color.RED,
          outlineColor: () => Color.BLUE,
          outlineWidth: () => 4.0,
        }),
      );

      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("renders translucent points with a color callback", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: () => Color.RED.withAlpha(0.6),
        }),
      );

      expect(scene).toRender([153, 0, 0, 255]);
    });

    it("filters points", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          filter: () => false,
        }),
      );
      expect(scene).toRender([0, 0, 0, 255]);

      primitive.filter = () => true;
      expect(scene).toRender([255, 255, 255, 255]);

      primitive.filter = undefined;
      expect(scene).toRender([255, 255, 255, 255]);
    });

    it("does not render filtered-in points if point.show = false", function () {
      const point = collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          filter: () => true,
        }),
      );
      expect(scene).toRender([255, 255, 255, 255]);

      point.show = false;
      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("renders points after switching between values and callbacks", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: () => Color.RED }),
      );
      expect(scene).toRender([255, 0, 0, 255]);

      primitive.color = Color.LIME;
      expect(scene).toRender([0, 255, 0, 255]);

      primitive.color = () => Color.BLUE;
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("renders points after a global value changes while a callback is set", function () {
      collection.add({ position }, new BufferPoint());

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          radius: () => 4.0,
          color: Color.RED,
        }),
      );
      expect(scene).toRender([255, 0, 0, 255]);

      primitive.color = Color.BLUE;
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("re-evaluates callbacks after makeStyleDirty", function () {
      collection.add({ position, featureId: 0 }, new BufferPoint());
      const colors = [Color.RED];

      const primitive = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: (point) => colors[point.featureId],
        }),
      );
      expect(scene).toRender([255, 0, 0, 255]);

      colors[0] = Color.BLUE;
      expect(scene).toRender([255, 0, 0, 255]);

      primitive.makeStyleDirty();
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("re-evaluates callbacks after a point moves", function () {
      const point = collection.add({ position }, new BufferPoint());
      const scratch = new Cartesian3();
      const evaluatedY = [];
      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: (p) => {
            evaluatedY.push(p.getPosition(scratch).y);
            return Color.RED;
          },
        }),
      );
      scene.renderForSpecs();

      point.setPosition(new Cartesian3(0, -2000, 0));
      scene.renderForSpecs();

      expect(evaluatedY).toEqual([-1000, -2000]);
    });

    it("evaluates callbacks only for changed points", function () {
      const point = collection.add({ position }, new BufferPoint());
      collection.add({ position }, new BufferPoint());

      let calls = 0;
      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: () => {
            calls++;
            return Color.RED;
          },
        }),
      );
      expect(scene).toRender([255, 0, 0, 255]);
      const initialCalls = calls;
      expect(initialCalls).toBeGreaterThanOrEqual(2);

      scene.renderForSpecs();
      expect(calls).toBe(initialCalls);

      point.setPosition(new Cartesian3(0, -1001, 0));
      scene.renderForSpecs();
      expect(calls).toBe(initialCalls + 1);
    });

    it("does not evaluate callbacks for points that are not drawn", function () {
      collection.add({ position, show: false }, new BufferPoint());
      collection.add({ position, featureId: 1 }, new BufferPoint());

      const evaluatedIds = [];
      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: (point) => {
            evaluatedIds.push(point.featureId);
            return Color.RED;
          },
          filter: (point) => point.featureId !== 1,
        }),
      );
      scene.renderForSpecs();

      expect(evaluatedIds).toEqual([]);
    });

    it("evaluates callbacks for added points", function () {
      scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: () => Color.LIME,
        }),
      );
      expect(scene).toRender([0, 0, 0, 255]);

      collection.add({ position }, new BufferPoint());
      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("renders one collection with a callback primitive and a global primitive", function () {
      collection.add({ position }, new BufferPoint());

      const red = scene.primitives.add(
        new CircleVectorPrimitive({ collection, color: () => Color.RED }),
      );
      const blue = scene.primitives.add(
        new CircleVectorPrimitive({
          collection,
          color: Color.BLUE,
          show: false,
        }),
      );
      expect(scene).toRender([255, 0, 0, 255]);

      red.show = false;
      blue.show = true;
      expect(scene).toRender([0, 0, 255, 255]);
    });

    it("picks points", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(new CircleVectorPrimitive({ collection }));

      expect(scene).toPickAndCall((result) => {
        expect(result.collection).toBe(collection);
        expect(result.index).toBe(0);
      });
    });

    it("does not pick if primitive.show = false", function () {
      collection.add({ position }, new BufferPoint());

      scene.primitives.add(
        new CircleVectorPrimitive({ collection, show: false }),
      );

      expect(scene).toPickAndCall((result) => {
        expect(result).toBeUndefined();
      });
    });
  },
  "WebGL",
);
