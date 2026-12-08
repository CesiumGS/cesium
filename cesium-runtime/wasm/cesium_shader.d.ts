/** A reflected texture in a GLSL program naga wrote. */
export interface GlslTexture {
  /** The name in the GLSL program. */
  name: string;
  /** The WGSL global it came from. */
  texture: string;
  /** The WGSL sampler global combined with it, if any. */
  sampler: string | null;
}

/** One GLSL ES 3.00 program, and what naga's reflection names in it. */
export interface GlslProgram {
  code: string;
  /** The names naga gave the uniform blocks, sorted. */
  uniformBlocks: string[];
  /** Sorted by name. */
  textures: GlslTexture[];
}

/** naga refused a source; `message` is naga's text. */
export class ShaderRefusal extends Error {
  name: "ShaderRefusal";
}

/** The shader module: naga at one pinned version. Trusted engine and host shaders only. */
export class ShaderModule {
  /** Throws a `ShaderRefusal` unless naga parses and validates `source`. */
  validate(source: string): void;
  /**
   * Every module-scope name in valid WGSL as naga's IR holds it (functions
   * but not entry points, named structs, constants, overrides, globals).
   */
  moduleNames(source: string): string[];
  /** One entry point as a whole GLSL ES 3.00 program for WebGL 2. */
  writeGlsl(
    source: string,
    options: { stage: "vertex" | "fragment"; entry: string },
  ): GlslProgram;
}

/** Loads the module from bytes, a compiled module or a Response; fetches nothing itself. */
export function loadShaderModule(
  source: BufferSource | WebAssembly.Module | Response | Promise<Response>,
): Promise<ShaderModule>;
