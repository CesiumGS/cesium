// @ts-check

import { DeveloperError, Math as CesiumMath, defined } from "@cesium/core";
import Cesium3DTilesetRefinementConstraint from "./Cesium3DTilesetRefinementConstraint.js";
/** @import Cesium3DTile from "./Cesium3DTile.js"; */

/**
 * The maximum number of constraints, because each constraint takes one bit of
 * a 32-bit signed integer mask.
 *
 * @private
 */
const MAXIMUM_CONSTRAINTS = 31;

/**
 * The refinement decision for a tile, from one constraint or from all the
 * constraints that apply to it.
 *
 * @private
 */
const RefinementDecision = Object.freeze({
  REFINE: 0,
  STOP: 1,
  DEFER: 2,
});

/**
 * A collection of up to 31 {@link Cesium3DTilesetRefinementConstraint} instances for a {@link Cesium3DTileset}.
 * When several constraints apply to a tile, the finer level of detail wins.
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
class Cesium3DTilesetRefinementConstraintCollection {
  /**
   * The decisions returned by classify. Exposed for testing.
   *
   * @ignore
   */
  static RefinementDecision = RefinementDecision;

  constructor() {
    /**
     * @type {Cesium3DTilesetRefinementConstraint[]}
     * @private
     */
    this._constraints = [];
    this._activeMask = 0;
  }

  /**
   * The number of constraints in the collection.
   *
   * @type {number}
   * @readonly
   */
  get length() {
    return this._constraints.length;
  }

  /**
   * Returns the constraint at the given index.
   *
   * @param {number} index The zero-based index of the constraint.
   * @returns {Cesium3DTilesetRefinementConstraint} The constraint at the index.
   */
  get(index) {
    return this._constraints[index];
  }

  /**
   * Returns whether the collection contains the given constraint.
   *
   * @param {Cesium3DTilesetRefinementConstraint} constraint The constraint to check.
   * @returns {boolean} Whether the collection contains the constraint.
   */
  contains(constraint) {
    return this._constraints.includes(constraint);
  }

  /**
   * Adds a constraint to the collection.
   *
   * @param {Cesium3DTilesetRefinementConstraint} constraint The constraint to add.
   * @returns {Cesium3DTilesetRefinementConstraint} The added constraint.
   * @exception {DeveloperError} constraint is required.
   * @exception {DeveloperError} constraint must be a Cesium3DTilesetRefinementConstraint.
   * @exception {DeveloperError} constraint is already in a collection.
   * @exception {DeveloperError} A collection can hold at most 31 constraints.
   */
  add(constraint) {
    if (!defined(constraint)) {
      throw new DeveloperError("constraint is required.");
    }
    if (!(constraint instanceof Cesium3DTilesetRefinementConstraint)) {
      throw new DeveloperError(
        "constraint must be a Cesium3DTilesetRefinementConstraint.",
      );
    }
    if (defined(constraint._collection)) {
      throw new DeveloperError("constraint is already in a collection.");
    }
    if (this._constraints.length >= MAXIMUM_CONSTRAINTS) {
      throw new DeveloperError(
        `A collection can hold at most ${MAXIMUM_CONSTRAINTS} constraints.`,
      );
    }

    constraint._collection = this;
    this._constraints.push(constraint);
    this._markDirty();
    return constraint;
  }

  /**
   * Removes a constraint from the collection.
   *
   * @param {Cesium3DTilesetRefinementConstraint} constraint The constraint to remove.
   * @returns {boolean} Whether the constraint was removed.
   */
  remove(constraint) {
    const index = this._constraints.indexOf(constraint);
    if (index === -1) {
      return false;
    }
    this._constraints.splice(index, 1);
    constraint._collection = undefined;
    this._markDirty();
    return true;
  }

  /**
   * Removes all constraints from the collection.
   */
  removeAll() {
    for (const constraint of this._constraints) {
      constraint._collection = undefined;
    }
    this._constraints.length = 0;
    this._markDirty();
  }

  /**
   * Computes a bitmask of the constraints that apply to a tile. A constraint
   * applies when the tile's bounding volume intersects the constraint's area.
   * Only the constraints in the parent mask are tested: a tile's content lies
   * inside its parent's bounding volume, so a constraint whose area misses the
   * parent cannot reach the tile's content.
   *
   * @param {Cesium3DTile} tile The tile to test.
   * @param {number} parentMask The mask of the tile's parent, or the collection's active mask for the root tile.
   * @returns {number} A bitmask of the constraints that apply to the tile.
   * @private
   */
  computeMask(tile, parentMask) {
    let mask = parentMask;
    for (let i = 0; i < this._constraints.length; ++i) {
      const bit = 1 << i;
      if (
        (mask & bit) !== 0 &&
        !this._constraints[i]._intersects(tile._boundingVolume)
      ) {
        mask &= ~bit;
      }
    }
    return mask;
  }

  /**
   * Compares a tile's measure with a constraint's range. Returns REFINE if the
   * tile is coarser than the range, STOP if it is at or finer than the fine
   * bound, and DEFER otherwise. NaN and negative measures are invalid and
   * return DEFER.
   *
   * @param {Cesium3DTilesetRefinementConstraint} constraint The constraint to classify against.
   * @param {number} m The tile's measure for this constraint.
   * @returns {number} A {@link RefinementDecision} value.
   * @private
   */
  classify(constraint, m) {
    if (Number.isNaN(m) || m < 0.0) {
      return RefinementDecision.DEFER;
    }
    if (m > constraint.maximumMeasure) {
      return RefinementDecision.REFINE;
    }
    if (m <= constraint.minimumMeasure) {
      return RefinementDecision.STOP;
    }

    return RefinementDecision.DEFER;
  }

  /**
   * Combines the refinement decisions of the constraints in a mask for a tile.
   * Each constraint evaluates the tile with its own measure. The finer
   * decision wins: REFINE if any constraint returns REFINE, STOP if all of
   * them return STOP, and DEFER otherwise. A mask that holds no constraint of
   * the collection returns DEFER.
   *
   * @param {number} mask The mask of the constraints to combine.
   * @param {Cesium3DTile} measuredTile The tile to measure: the tile itself, or its parent.
   * @returns {number} A {@link RefinementDecision} value.
   * @private
   */
  combine(mask, measuredTile) {
    let classified = false;
    let allStop = true;
    for (let i = 0; i < this._constraints.length; ++i) {
      const bit = 1 << i;
      if ((mask & bit) === 0) {
        continue;
      }
      classified = true;
      const constraint = this._constraints[i];
      const m = constraint._measure(
        measuredTile,
        measuredTile._refinementConstraintDepth,
      );
      const decision = this.classify(constraint, m);
      if (decision === RefinementDecision.REFINE) {
        return RefinementDecision.REFINE;
      }
      if (decision !== RefinementDecision.STOP) {
        allStop = false;
      }
    }
    return classified && allStop
      ? RefinementDecision.STOP
      : RefinementDecision.DEFER;
  }

  /**
   * Adjusts a tile's screen space error so that the traversal follows the
   * combined decision of the constraints that apply to the tile. REFINE
   * raises the error to just above the threshold, STOP caps it at the
   * threshold, and DEFER leaves it unchanged. The camera's error is kept when
   * it already satisfies the bound, which keeps the priority differences
   * between tiles.
   * <p>
   * The progressive resolution error affects which tiles load, not the final
   * level of detail, so REFINE leaves it unchanged. When the root is tested
   * with the tileset's geometric error, there is no parent tile to measure.
   * REFINE is used so that the traversal still reaches the root when the
   * camera is far away.
   * </p>
   *
   * @param {Cesium3DTile} tile The tile.
   * @param {boolean} useParentGeometricError Whether the error was computed with the parent's geometric error. If so, the constraints measure the parent.
   * @param {boolean} isProgressiveResolutionCall Whether the error was computed for the progressive resolution height.
   * @param {number} cameraError The screen space error computed from the camera.
   * @param {number} threshold The maximum screen space error. The traversal refines a tile whose error is greater than this.
   * @returns {number} The adjusted screen space error.
   * @private
   */
  adjustScreenSpaceError(
    tile,
    useParentGeometricError,
    isProgressiveResolutionCall,
    cameraError,
    threshold,
  ) {
    if (tile._refinementConstraintMask === 0) {
      return cameraError;
    }

    const measuredTile = useParentGeometricError ? tile.parent : tile;

    let decision;
    if (!defined(measuredTile)) {
      decision = RefinementDecision.REFINE;
    } else {
      decision = this.combine(tile._refinementConstraintMask, measuredTile);
    }

    if (decision === RefinementDecision.STOP) {
      return Math.min(cameraError, threshold);
    }

    if (decision === RefinementDecision.REFINE) {
      if (isProgressiveResolutionCall) {
        return cameraError;
      }
      const epsilon = CesiumMath.EPSILON5 * Math.max(threshold, 1.0);
      return Math.max(cameraError, threshold + epsilon);
    }

    return cameraError;
  }

  /**
   * Recomputes the mask of enabled constraints. Called whenever a constraint is
   * added, removed, or changes.
   *
   * @private
   */
  _markDirty() {
    let mask = 0;
    for (let i = 0; i < this._constraints.length; ++i) {
      if (this._constraints[i].enabled) {
        mask |= 1 << i;
      }
    }
    this._activeMask = mask;
  }
}

export default Cesium3DTilesetRefinementConstraintCollection;
