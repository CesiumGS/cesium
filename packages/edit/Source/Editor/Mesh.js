// @ts-check

import { destroyObject } from "@cesium/core";
import OverlayRenderer from "./OverlayRenderer.js";
import WasmMeshAttributeTranslator from "./WasmMeshAttributeTranslator.js";

/** @import { Matrix4, OrientedBoundingBox } from "@cesium/core"; */
/** @import { FrameState, GeometryAttributeDescriptor, GeometrySource } from "@cesium/engine"; */
/** @import { MeshEditor as WasmMeshEditor, OverlayViews } from "@cesium/mesh-editor"; */
/** @import MeshEditorGroup from "./MeshEditorGroup.js"; */
/** @import MeshEditorStyle from "./MeshEditorStyle.js"; */

/**
 * <div class="notice">
 * Use {@link MeshEditor#addMesh} to create a mesh. Do not call the constructor
 * directly.
 * </div>
 *
 * A mesh in a {@link MeshEditor}. Picking one of its vertices, edges or faces
 * returns it as the pick result's <code>primitive</code>. A mesh belongs to
 * one editor, and is destroyed when removed from it.
 *
 * @alias Mesh
 * @internalConstructor
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
class Mesh {
  /** @type {string|undefined} */
  #name;

  /** @type {MeshEditorGroup} */
  #parent;

  /** @type {WasmMeshEditor} */
  #wasmEditor;

  /**
   * Hides the source, if it has a <code>show</code> property, and creates the
   * mesh's overlay renderer.
   *
   * @param {object} options
   * @param {GeometrySource} options.source The geometry being edited.
   * @param {Matrix4} options.worldMatrix The transform from the source's local coordinates to world coordinates.
   * @param {string} [options.name] The mesh's name.
   * @param {MeshEditorGroup} options.parent The group holding the mesh.
   * @param {WasmMeshEditor} options.wasmEditor The wasm editor holding the mesh.
   * @param {bigint} options.key The mesh's key in its editor's wasm.
   * @param {*} options.module The loaded wasm module.
   * @param {MeshEditorStyle} options.style The editor's style, shared by its meshes.
   */
  constructor(options) {
    /**
     * The geometry being edited.
     *
     * @type {GeometrySource}
     * @readonly
     */
    this.source = options.source;

    this.#name = options.name;
    this.#parent = options.parent;
    this.#wasmEditor = options.wasmEditor;

    /**
     * Whether to draw the mesh's vertices, edges and faces.
     *
     * @type {boolean}
     * @default true
     */
    this.show = true;

    /**
     * The mesh's key in its editor's wasm.
     *
     * @type {bigint}
     * @ignore
     */
    this._key = options.key;

    /**
     * Draws the mesh's overlay.
     *
     * @type {OverlayRenderer}
     * @ignore
     */
    this._renderer = new OverlayRenderer({
      module: options.module,
      mesh: this,
      style: options.style,
      modelMatrix: options.worldMatrix,
    });

    // TODO: consider an interface that guarantees the source can be shown/hidden.
    const { source } = this;
    if ("show" in source) {
      source.show = false;
    }
  }

  /**
   * The mesh's name, or <code>undefined</code> if it wasn't given one.
   *
   * @type {string|undefined}
   * @readonly
   */
  get name() {
    return this.#name;
  }

  /**
   * The group holding the mesh: the one it was added to, or the editor's
   * {@link MeshEditor#root} group.
   *
   * @type {MeshEditorGroup}
   * @readonly
   */
  get parent() {
    return this.#parent;
  }

  /**
   * Gets the list of attributes on the mesh, such as <code>POSITION</code>, or
   * any custom attributes added to the mesh.
   *
   * @returns {GeometryAttributeDescriptor[]} The attributes.
   */
  getAttributes() {
    return this.#wasmEditor
      .meshAttributes(this._key)
      .map(WasmMeshAttributeTranslator.toDescriptor);
  }

  /**
   * The mesh's world-space oriented bounding box, or <code>undefined</code> if
   * it has no vertices. Don't modify it.
   *
   * @type {OrientedBoundingBox|undefined}
   * @readonly
   */
  get orientedBoundingBox() {
    return this._renderer.boundingVolume;
  }

  /**
   * The transform from the mesh's local coordinates to world coordinates.
   * Starts as the world matrix passed to {@link MeshEditor#addMesh}. Setting
   * it doesn't change the source. Don't modify it; assign a new matrix instead.
   *
   * @type {Matrix4}
   */
  get modelMatrix() {
    return this._renderer.modelMatrix;
  }

  set modelMatrix(value) {
    this._renderer.setModelMatrix(value);
  }

  /**
   * Updates the renderer. Draws nothing when <code>show</code> is false, but
   * still uploads the overlay views.
   *
   * @param {FrameState} frameState The frame state.
   * @param {OverlayViews} [overlayViews] The mesh's overlay views, if the overlay changed. Read right before this call, with no calls into wasm in between.
   * @ignore
   */
  _update(frameState, overlayViews) {
    const renderer = this._renderer;
    renderer.show = this.show;
    renderer.update(frameState, overlayViews);
  }

  /**
   * @returns {boolean} <code>true</code> if the mesh was removed from its editor; otherwise, <code>false</code>.
   */
  isDestroyed() {
    return false;
  }

  /**
   * Destroys the overlay renderer and shows the source, if it has a
   * <code>show</code> property. Called by the editor when it removes the mesh.
   *
   * @ignore
   */
  _destroy() {
    this._renderer.destroy();

    const { source } = this;
    if ("show" in source) {
      source.show = true;
    }

    destroyObject(this);
  }
}

export default Mesh;
