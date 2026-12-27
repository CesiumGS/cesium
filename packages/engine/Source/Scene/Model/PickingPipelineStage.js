import { Color, ComponentDatatype, defined } from "@cesium/core";
import Buffer from "../../Renderer/Buffer.js";
import BufferUsage from "../../Renderer/BufferUsage.js";
import ShaderDestination from "../../Renderer/ShaderDestination.js";
import InstanceAttributeSemantic from "../InstanceAttributeSemantic.js";
import ModelComponents from "../ModelComponents.js";
import ModelType from "./ModelType.js";
import ModelUtility from "./ModelUtility.js";

/**
 * The picking pipeline stage is responsible for handling picking of primitives.
 *
 * @namespace PickingPipelineStage
 * @private
 */
const PickingPipelineStage = {
  name: "PickingPipelineStage", // Helps with debugging
};

/**
 * Builds the GLSL expression for the float snap payload written during a
 * snapping pass (see {@link Scene#snap}), from the expression that evaluates
 * to the primitive's RGBA8-normalized pick color.
 *
 * Channel layout (RGBA32F snap framebuffer):
 * <ul>
 *   <li>R: pick ID, repacked from the RGBA8 pick color to a uint32 via
 *       <code>rgba8UnormToUint32</code> (injected by DerivedCommand.createSnapDerivedCommand).
 *       Implicitly cast to float32, which represents far more pick IDs than occur in practice.</li>
 *   <li>G: isEdge flag (0.0/1.0). <code>isEdge</code> is a ModelFS.glsl global, set by
 *       edge-pass fragments under <code>u_isEdgePass</code>.</li>
 *   <li>B: linear eye-space depth (<code>-v_positionEC.z</code>, meters). Eye space is
 *       global across multifrustum and independent of log-depth encoding.</li>
 *   <li>A: unused</li>
 * </ul>
 *
 * @param {string} pickId The GLSL expression for the RGBA8 pick color.
 * @returns {string} The GLSL expression for the snap payload.
 *
 * @private
 */
function snapIdFromPickId(pickId) {
  return `vec4(rgba8UnormToUint32(${pickId}), isEdge ? 1.0 : 0.0, -v_positionEC.z, 0.0)`;
}

/**
 * Process a primitive. This modifies the following parts of the render resources:
 * <ul>
 *  <li>adds attribute and varying declaration for the pick color vertex attribute in the vertex shader for instanced meshes</li>
 *  <li>adds declaration for the pick color uniform for non-instanced meshes</li>
 *  <li>adds defines in the shader for when picking is enabled</li>
 *  <li>creates the pick ID objects in the context</li>
 * </ul>
 * @param {PrimitiveRenderResources} renderResources The render resources for this primitive.
 * @param {ModelComponents.Primitive} primitive The primitive.
 * @param {FrameState} frameState The frame state.
 */
PickingPipelineStage.process = function (
  renderResources,
  primitive,
  frameState,
) {
  const context = frameState.context;
  const runtimeNode = renderResources.runtimeNode;
  const shaderBuilder = renderResources.shaderBuilder;
  const model = renderResources.model;
  const instances = runtimeNode.node.instances;

  if (renderResources.hasPropertyTable) {
    processPickTexture(renderResources, primitive, instances, context);
  } else if (defined(instances)) {
    // For instanced meshes, a pick color vertex attribute is used.
    processInstancedPickIds(renderResources, context);
  } else {
    // For non-instanced meshes, a pick color uniform is used.
    const pickObject = buildPickObject(renderResources);

    const pickId = context.createPickId(pickObject);
    model._pipelineResources.push(pickId);
    model._pickIds.push(pickId);

    shaderBuilder.addUniform(
      "vec4",
      "czm_pickColor",
      ShaderDestination.FRAGMENT,
    );

    const uniformMap = renderResources.uniformMap;
    uniformMap.czm_pickColor = function () {
      return pickId.color;
    };

    renderResources.pickId = "czm_pickColor";
    renderResources.snapId = snapIdFromPickId(renderResources.pickId);
  }

  if (!defined(model.classificationType) && model.hasDrapedVectors()) {
    renderResources.pickId = `vectorPickColorOver(${renderResources.pickId})`;
  }
};

/**
 * @private
 */
function buildPickObject(renderResources, instanceId, featureId) {
  const model = renderResources.model;

  // Primitives that wrap Model may define the pickObject differently.
  if (defined(model.pickObject)) {
    return model.pickObject;
  }

  const detailPickObject = {
    model: model,
    node: renderResources.runtimeNode,
    primitive: renderResources.runtimePrimitive,
  };

  let pickObject;

  if (ModelType.is3DTiles(model.type)) {
    // For 3D Tiles, the pick object's content and primitive are set to the Cesium3DTileContent that owns the model
    // and the tileset it belongs to, respectively. The detail pick object is returned under the detail key.
    const content = model.content;
    pickObject = {
      content: content,
      primitive: content.tileset,
      detail: detailPickObject,
    };
  } else {
    // For models, the model itself is returned as the primitive, with the detail pick object under the detail key.
    pickObject = {
      primitive: model,
      detail: detailPickObject,
    };
  }

  pickObject.id = model.id;

  if (defined(instanceId)) {
    // For instanced models, an instanceId property is added to the pick object.
    pickObject.instanceId = instanceId;
  }

  if (defined(featureId)) {
    // For instanced models with EXT_instance_features but no propertyTable,
    // expose the resolved feature ID on the pick object.
    pickObject.featureId = featureId;
  }

  return pickObject;
}

function processPickTexture(renderResources, primitive, instances) {
  const model = renderResources.model;
  let featureTableId;
  let featureIdAttribute;
  const featureIdLabel = model.featureIdLabel;
  const instanceFeatureIdLabel = model.instanceFeatureIdLabel;

  if (defined(model.featureTableId)) {
    // Extract the Feature Table ID from the Cesium3DTileContent.
    featureTableId = model.featureTableId;
  } else if (defined(instances)) {
    // Extract the Feature Table ID from the instanced Feature ID attributes.
    featureIdAttribute = ModelUtility.getFeatureIdsByLabel(
      instances.featureIds,
      instanceFeatureIdLabel,
    );
    featureTableId = featureIdAttribute.propertyTableId;
  } else {
    // Extract the Feature Table ID from the primitive Feature ID attributes.
    featureIdAttribute = ModelUtility.getFeatureIdsByLabel(
      primitive.featureIds,
      featureIdLabel,
    );
    featureTableId = featureIdAttribute.propertyTableId;
  }

  const featureTable = model.featureTables[featureTableId];

  const shaderBuilder = renderResources.shaderBuilder;
  shaderBuilder.addUniform(
    "sampler2D",
    "model_pickTexture",
    ShaderDestination.FRAGMENT,
  );

  const batchTexture = featureTable.batchTexture;
  renderResources.uniformMap.model_pickTexture = function () {
    return batchTexture.pickTexture ?? batchTexture.defaultTexture;
  };

  // The feature ID is ignored if it is greater than the number of features.
  renderResources.pickId =
    "((selectedFeature.id < int(model_featuresLength)) ? texture(model_pickTexture, selectedFeature.st) : vec4(0.0))";
  renderResources.snapId = snapIdFromPickId(renderResources.pickId);
}

function getInstanceFeatureIdInfo(renderResources) {
  const model = renderResources.model;
  const instances = renderResources.runtimeNode.node.instances;
  if (
    !defined(instances) ||
    !defined(instances.featureIds) ||
    !defined(model.instanceFeatureIdLabel)
  ) {
    return undefined;
  }

  const featureIds = ModelUtility.getFeatureIdsByLabel(
    instances.featureIds,
    model.instanceFeatureIdLabel,
  );
  if (!defined(featureIds)) {
    return undefined;
  }

  if (featureIds instanceof ModelComponents.FeatureIdAttribute) {
    const attribute = ModelUtility.getAttributeBySemantic(
      instances,
      InstanceAttributeSemantic.FEATURE_ID,
      featureIds.setIndex,
    );
    if (!defined(attribute) || !defined(attribute.typedArray)) {
      return undefined;
    }

    return {
      typedArray: attribute.typedArray,
      nullFeatureId: featureIds.nullFeatureId,
    };
  }

  if (featureIds instanceof ModelComponents.FeatureIdImplicitRange) {
    return {
      offset: featureIds.offset,
      repeat: featureIds.repeat,
      nullFeatureId: featureIds.nullFeatureId,
    };
  }

  return undefined;
}

function getInstanceFeatureId(featureIdInfo, instanceIndex) {
  if (!defined(featureIdInfo)) {
    return undefined;
  }

  let featureId;
  if (defined(featureIdInfo.typedArray)) {
    if (instanceIndex >= featureIdInfo.typedArray.length) {
      return undefined;
    }
    featureId = Math.round(featureIdInfo.typedArray[instanceIndex]);
  } else if (defined(featureIdInfo.repeat)) {
    featureId =
      featureIdInfo.offset + Math.floor(instanceIndex / featureIdInfo.repeat);
  } else {
    featureId = featureIdInfo.offset;
  }

  if (
    defined(featureIdInfo.nullFeatureId) &&
    featureId === featureIdInfo.nullFeatureId
  ) {
    return undefined;
  }

  return featureId;
}

function processInstancedPickIds(renderResources, context) {
  const instanceCount = renderResources.instanceCount;
  const pickIdsTypedArray = new Uint8Array(instanceCount * 4);

  const model = renderResources.model;
  const featureIdInfo = getInstanceFeatureIdInfo(renderResources);

  const pipelineResources = model._pipelineResources;
  const pickIds = model._pickIds;
  for (let i = 0; i < instanceCount; i++) {
    const featureId = getInstanceFeatureId(featureIdInfo, i);
    const pickObject = buildPickObject(renderResources, i, featureId);

    const pickId = context.createPickId(pickObject);
    pipelineResources.push(pickId);
    pickIds.push(pickId);

    const pickColor = pickId.color;
    pickIdsTypedArray[i * 4 + 0] = Color.floatToByte(pickColor.red);
    pickIdsTypedArray[i * 4 + 1] = Color.floatToByte(pickColor.green);
    pickIdsTypedArray[i * 4 + 2] = Color.floatToByte(pickColor.blue);
    pickIdsTypedArray[i * 4 + 3] = Color.floatToByte(pickColor.alpha);
  }

  const pickIdsBuffer = Buffer.createVertexBuffer({
    context: context,
    typedArray: pickIdsTypedArray,
    usage: BufferUsage.STATIC_DRAW,
  });
  // Destruction of resources allocated by the Model
  // is handled by Model.destroyPipelineResources().
  pickIdsBuffer.vertexArrayDestroyable = false;
  const hasCpuCopy = false;
  model.statistics.addBuffer(pickIdsBuffer, hasCpuCopy);
  pipelineResources.push(pickIdsBuffer);

  const pickIdsVertexAttribute = {
    index: renderResources.attributeIndex++,
    vertexBuffer: pickIdsBuffer,
    componentsPerAttribute: 4,
    componentDatatype: ComponentDatatype.UNSIGNED_BYTE,
    normalize: true,
    offsetInBytes: 0,
    strideInBytes: 0,
    instanceDivisor: 1,
  };

  renderResources.attributes.push(pickIdsVertexAttribute);

  const shaderBuilder = renderResources.shaderBuilder;
  shaderBuilder.addDefine("USE_PICKING", undefined, ShaderDestination.BOTH);
  shaderBuilder.addAttribute("vec4", "a_pickColor");
  shaderBuilder.addVarying("vec4", "v_pickColor");
  renderResources.pickId = "v_pickColor";
  renderResources.snapId = snapIdFromPickId(renderResources.pickId);
}

export default PickingPipelineStage;
