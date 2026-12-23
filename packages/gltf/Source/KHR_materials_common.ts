/**
 * @private
 */
export namespace KHR_materials_common {
  /**
   * The KHR_materials_common material extension, which has no schema file.
   *
   * @private
   */
  export interface Material {
    technique?: string;
    values?: Record<string, unknown>;
    doubleSided?: boolean;
    transparent?: boolean;
  }
}
