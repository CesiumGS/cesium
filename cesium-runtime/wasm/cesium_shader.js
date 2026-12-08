// The shader module's side in JavaScript (CS-57, docs/design/wgsl-input.md,
// section 4.3): loads cesium_shader.wasm, which is naga at one pinned version,
// and runs its two jobs on strings. Nothing here fetches: the caller passes
// bytes, a compiled module or a Response, and decides when the module loads
// (lazily, on the first page WGSL or WebGL 2 hook). Trusted engine and host
// shaders only.

const STATUS_OK = 0;
const STATUS_REFUSED = 1;
const STAGES = { vertex: 0, fragment: 1 };

/** naga refused a source. `message` is naga's text. */
export class ShaderRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = "ShaderRefusal";
  }
}

export class ShaderModule {
  #x;
  #make;
  #encoder = new TextEncoder();
  #decoder = new TextDecoder();

  /** @param {() => WebAssembly.Exports} make Makes a fresh instance. */
  constructor(make) {
    this.#make = make;
    this.#x = make();
  }

  /** Copies `text` into the module; returns where, and how many bytes. */
  #put(text) {
    const bytes = this.#encoder.encode(text);
    if (bytes.length === 0) {
      return { ptr: 0, len: 0 };
    }
    const ptr = this.#x.cesium_shader_alloc(bytes.length);
    if (ptr === 0) {
      throw new Error("cesium-shader: out of memory");
    }
    new Uint8Array(this.#x.memory.buffer, ptr, bytes.length).set(bytes);
    return { ptr, len: bytes.length };
  }

  #result() {
    const len = this.#x.cesium_shader_result_len();
    if (len === 0) {
      return "";
    }
    const ptr = this.#x.cesium_shader_result_ptr();
    return this.#decoder.decode(
      new Uint8Array(this.#x.memory.buffer, ptr, len),
    );
  }

  /** Runs `job` over copies of `texts` and frees them; returns [status, result]. */
  #run(texts, job) {
    // After a trap the instance's memory is in an unknown state: it was marked
    // dead, and this use starts a fresh one.
    this.#x ??= this.#make();
    const x = this.#x;
    const blocks = [];
    try {
      for (const text of texts) {
        blocks.push(this.#put(text));
      }
      const status = job(blocks);
      return [status, this.#result()];
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) {
        this.#x = null;
      }
      throw error;
    } finally {
      if (this.#x === x) {
        for (const { ptr, len } of blocks) {
          x.cesium_shader_free(ptr, len);
        }
      }
    }
  }

  /**
   * Parses and validates WGSL, every flag on and no optional capability.
   * Throws a `ShaderRefusal` with naga's text.
   *
   * @param {string} source
   * @returns {void}
   */
  validate(source) {
    const [status, text] = this.#run([source], ([s]) =>
      this.#x.cesium_shader_validate(s.ptr, s.len),
    );
    if (status !== STATUS_OK) {
      throw new ShaderRefusal(text || `status ${status}`);
    }
  }

  /**
   * Every module-scope name in valid WGSL, as naga's IR holds it: functions
   * (entry points excluded), named structs, constants, overrides and globals.
   * Throws a `ShaderRefusal` with naga's text.
   *
   * @param {string} source
   * @returns {string[]}
   */
  moduleNames(source) {
    const [status, text] = this.#run([source], ([s]) =>
      this.#x.cesium_shader_names(s.ptr, s.len),
    );
    if (status !== STATUS_OK) {
      throw new ShaderRefusal(text || `status ${status}`);
    }
    return JSON.parse(text);
  }

  /**
   * Writes one entry point of the WGSL as a whole GLSL ES 3.00 program for
   * WebGL 2. Throws a `ShaderRefusal` with naga's text.
   *
   * @param {string} source
   * @param {{ stage: "vertex" | "fragment", entry: string }} options
   * @returns {{ code: string, uniformBlocks: string[], textures: { name: string, texture: string, sampler: string | null }[] }}
   */
  writeGlsl(source, { stage, entry }) {
    if (!(stage in STAGES)) {
      throw new TypeError(
        `cesium-shader: stage must be "vertex" or "fragment"`,
      );
    }
    const [status, text] = this.#run([source, entry], ([s, e]) =>
      this.#x.cesium_shader_glsl(s.ptr, s.len, STAGES[stage], e.ptr, e.len),
    );
    if (status !== STATUS_OK) {
      if (status === STATUS_REFUSED) {
        throw new ShaderRefusal(text);
      }
      throw new Error(`cesium-shader: bad argument (status ${status})`);
    }
    return JSON.parse(text);
  }
}

/**
 * Loads the shader module.
 *
 * @param {BufferSource | WebAssembly.Module | Response | Promise<Response>} source
 * @returns {Promise<ShaderModule>}
 */
export async function loadShaderModule(source) {
  const resolved = await source;
  // Compile once; a reload after a trap instantiates the same compiled module.
  let compiled;
  if (resolved instanceof WebAssembly.Module) {
    compiled = resolved;
  } else if (typeof Response !== "undefined" && resolved instanceof Response) {
    compiled = (await WebAssembly.instantiateStreaming(resolved, {})).module;
  } else {
    compiled = await WebAssembly.compile(resolved);
  }
  return new ShaderModule(() => new WebAssembly.Instance(compiled, {}).exports);
}
