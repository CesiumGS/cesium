// @ts-check

import getStringFromTypedArray from "./getStringFromTypedArray.js";

/**
 * Reads the 4-character magic string at the start of a binary format.
 *
 * @param {Uint8Array} uint8Array The binary data.
 * @param {number} [byteOffset=0] The byte offset of the magic string.
 * @returns {string} The magic string.
 *
 * @internal
 */
function getMagic(uint8Array, byteOffset) {
  byteOffset = byteOffset ?? 0;
  return getStringFromTypedArray(
    uint8Array,
    byteOffset,
    Math.min(4, uint8Array.length),
  );
}
export default getMagic;
