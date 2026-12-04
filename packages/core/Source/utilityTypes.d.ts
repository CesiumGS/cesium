// Utility types for accessing TypeScript features while keeping compatibility
// with JSDoc and tsd-jsdoc.
//
// TypeScript sees implementations below, for type checking. JSDoc does NOT see
// this file, and instead displays the type name (e.g. `KeyOf<X>`) verbatim.
// `npm run build-ts` appends this file to `@cesium/core` type definitions.
//
// TypeScript also provides a set of built-in utility types, documented here:
// https://www.typescriptlang.org/docs/handbook/utility-types.html

export type KeyOf<T> = keyof T;
export type Intersection<A, B, C = {}> = A & B & C;
