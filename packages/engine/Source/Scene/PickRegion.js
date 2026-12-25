import {
  BoundingRectangle,
  Cartesian2,
  Cartesian3,
  Check,
  Ray,
  ShowGeometryInstanceAttribute,
  defined,
  oneTimeWarning,
} from "@cesium/core";
import Cesium3DTileFeature from "./Cesium3DTileFeature.js";
import { pickBegin, pickEnd } from "./Picking.js";
import SnapFramebuffer from "./SnapFramebuffer.js";

/**
 * Implementation of {@link Scene#pickRegion}, and the region render that
 * {@link Scene#snap} builds on.
 *
 * A region render is an offscreen pick render (via <code>pickBegin</code>/
 * <code>pickEnd</code>) into an RGBA32F framebuffer. Each pixel carries:
 * <ul>
 *   <li>R: pick ID (uint32)</li>
 *   <li>G: isEdge flag (0.0/1.0)</li>
 *   <li>B: linear eye-space depth (meters)</li>
 *   <li>A: unused</li>
 * </ul>
 * The payload expression is built in PickingPipelineStage (DrawCommand.snapId)
 * and compiled into a derived shader by DerivedCommand.createSnapDerivedCommand.
 * Only commands with a <code>snapId</code> (i.e. Model-pipeline primitives)
 * write it; other commands render depth-only and just occlude.
 *
 * @namespace PickRegion
 *
 * @private
 */
const PickRegion = {};

const scratchRectangle = new BoundingRectangle(0.0, 0.0, 3.0, 3.0);
const scratchRay = new Ray();
const scratchOffset = new Cartesian3();

/**
 * Unprojects an eye-space depth at window coordinates into a world position.
 *
 * @param {Scene} scene
 * @param {Cartesian2} windowCoords
 * @param {number} depth Distance from the camera plane along the view direction.
 * @returns {Cartesian3|undefined}
 *
 * @private
 */
export function depthToWorld(scene, windowCoords, depth) {
  const ray = scene.camera.getPickRay(windowCoords, scratchRay);
  if (!defined(ray)) {
    return undefined;
  }

  // Convert perpendicular depth to distance along the (non-axis-aligned) ray.
  const cos = Cartesian3.dot(ray.direction, scene.camera.directionWC);
  if (cos <= 0.0) {
    return undefined;
  }

  const offset = Cartesian3.multiplyByScalar(
    ray.direction,
    depth / cos,
    scratchOffset,
  );
  return Cartesian3.add(ray.origin, offset, new Cartesian3());
}

// Hide objects for one render. Returns a function restoring their previous
// visibility, so state set by the caller is preserved.
function hideObjects(objects) {
  const restores = [];
  for (const object of objects ?? []) {
    if (!defined(object)) {
      continue;
    }

    if (
      object instanceof Cesium3DTileFeature ||
      (defined(object.primitive) && typeof object.show === "boolean")
    ) {
      const show = object.show;
      object.show = false;
      restores.push(() => (object.show = show));
      continue;
    }

    const primitive = object.primitive ?? object;
    const attributes =
      defined(object.id) &&
      typeof primitive.getGeometryInstanceAttributes === "function"
        ? primitive.getGeometryInstanceAttributes(object.id)
        : undefined;
    if (defined(attributes) && defined(attributes.show)) {
      const show = attributes.show[0] === 1;
      attributes.show = ShowGeometryInstanceAttribute.toValue(
        false,
        attributes.show,
      );
      restores.push(
        () =>
          (attributes.show = ShowGeometryInstanceAttribute.toValue(
            show,
            attributes.show,
          )),
      );
    } else if (typeof primitive.show === "boolean") {
      const show = primitive.show;
      primitive.show = false;
      restores.push(() => (primitive.show = show));
    }
  }

  // Reverse order, so an object listed twice ends up as it was.
  return () => {
    for (let i = restores.length - 1; i >= 0; --i) {
      restores[i]();
    }
  };
}

// SnapFramebuffer reads a region centered on a pixel, so its size must be odd.
function toOddPixels(size) {
  const pixels = Math.max(1, Math.round(size));
  return pixels % 2 === 0 ? pixels + 1 : pixels;
}

/**
 * Renders a region once and returns every hit, with offsets from the center
 * in drawing-buffer pixels.
 *
 * @param {Scene} scene
 * @param {Cartesian2} windowPosition Window coordinates at the center of the region.
 * @param {number} width Width of the region in drawing-buffer pixels, rounded up to odd.
 * @param {number} height Height of the region in drawing-buffer pixels, rounded up to odd.
 * @param {object[]|undefined} exclude Objects to render as if hidden.
 * @param {string} apiName Name used in the unsupported-platform warning.
 * @returns {object[]|undefined} Hits, or undefined if float color attachments are unsupported.
 *
 * @private
 */
export function renderRegion(
  scene,
  windowPosition,
  width,
  height,
  exclude,
  apiName,
) {
  const { context, defaultView } = scene;
  if (!context.colorBufferFloat) {
    oneTimeWarning(
      `${apiName}-color-buffer-float`,
      `${apiName} requires the EXT_color_buffer_float extension, which is not supported on this platform.`,
    );
    return undefined;
  }

  // Created lazily so applications that never use it pay no framebuffer cost.
  if (!defined(defaultView.snapFramebuffer)) {
    defaultView.snapFramebuffer = new SnapFramebuffer(context);
  }
  const framebuffer = defaultView.snapFramebuffer;

  const restore = hideObjects(exclude);
  try {
    const drawingBufferRectangle = scratchRectangle;
    pickBegin(
      scene,
      windowPosition,
      drawingBufferRectangle,
      toOddPixels(width),
      toOddPixels(height),
      {
        framebuffer: framebuffer,
        snap: true,
      },
    );
    const hits = framebuffer.end(drawingBufferRectangle);
    pickEnd(scene);
    return hits;
  } finally {
    restore();
  }
}

/**
 * Returns every hit in a screen-space region around
 * <code>windowPosition</code>. See {@link Scene#pickRegion} for the public API.
 *
 * @param {Scene} scene
 * @param {Cartesian2} windowPosition Window coordinates at the center of the region.
 * @param {object} [options] Object with the following properties:
 * @param {number} [options.width=3] Width of the region in window pixels.
 * @param {number} [options.height=options.width] Height of the region in window pixels.
 * @param {object[]} [options.exclude] Objects to render as if hidden.
 * @returns {ScenePickRegionHit[] | undefined}
 *
 * @private
 */
PickRegion.pickRegion = function (scene, windowPosition, options) {
  //>>includeStart('debug', pragmas.debug);
  Check.defined("windowPosition", windowPosition);
  //>>includeEnd('debug');

  const { canvas } = scene;
  const xScale =
    canvas.clientWidth > 0 ? scene.drawingBufferWidth / canvas.clientWidth : 1;
  const yScale =
    canvas.clientHeight > 0
      ? scene.drawingBufferHeight / canvas.clientHeight
      : 1;
  const width = options?.width ?? 3;
  const height = options?.height ?? width;

  const hits = renderRegion(
    scene,
    windowPosition,
    width * xScale,
    height * yScale,
    options?.exclude,
    "Scene.pickRegion",
  );
  if (!defined(hits)) {
    return undefined;
  }

  return hits.map((hit) => {
    const hitWindowPosition = new Cartesian2(
      windowPosition.x + hit.x / xScale,
      windowPosition.y + hit.y / yScale,
    );
    return {
      object: hit.object,
      isEdge: hit.isEdge,
      depth: hit.depth,
      windowPosition: hitWindowPosition,
      position: depthToWorld(scene, hitWindowPosition, hit.depth),
    };
  });
};

// Exposed for testing.
PickRegion._hideObjects = hideObjects;

export default PickRegion;
