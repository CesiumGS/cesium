// A small interpreter for the shader functions the tests run on the CPU: the
// df64 library (`DF64_WGSL`, `DF64_MATH_WGSL`) and the residual helpers
// (`RESIDUAL_*`), in WGSL or GLSL ES, as their text is shipped. It reads
// functions only: `fn` (WGSL) or `float f(float a, …)` (GLSL) headers,
// `var`/`let`/typed declarations, assignment, `if`/`else`, `return`, the
// operators those libraries use (arithmetic, comparisons, `&&`, `||`, `!`,
// `?:`, `&`, `<<`), swizzles, `vec2f`/`vec4f` constructors and the builtins
// they call. With `float32`, every float operation is rounded to float32
// (Math.fround) and exp, log, sqrt, sin, cos and atan are taken correctly
// rounded: an idealized GPU with no fused multiply-add and no reordering.
// Nothing here evaluates source as JavaScript. Where it differs from a GPU:
// `u32()` wraps a negative where WGSL saturates, and `min`/`max` return NaN
// for a NaN operand where Metal returns the other operand.

/** A value: a scalar, a bool, or a vector's lanes. */
export type ShaderValue = number | boolean | number[];
export type ShaderFunction = (...args: ShaderValue[]) => ShaderValue;

export interface ShaderSimOptions {
  /** Round every float operation to float32 (default false: float64). */
  readonly float32?: boolean;
}

type Env = Map<string, ShaderValue | undefined>;
type Expr = (env: Env) => ShaderValue;
type Stmt = (env: Env) => { value: ShaderValue } | undefined;

const TOKEN =
  /\s+|\/\/[^\n]*|(\d+\.?\d*(?:[eE][+-]?\d+)?[uif]?)|([A-Za-z_]\w*)|(->|<<|<=|>=|==|!=|&&|\|\||[-+*/<>=!&(){};:,.?])/y;

function tokenize(source: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(source);
    if (!m) {
      throw new Error(`shaderSim: can't read '${source.slice(at, at + 20)}'`);
    }
    const t = m[1] ?? m[2] ?? m[3];
    if (t !== undefined) {
      out.push(t);
    }
  }
  return out;
}

const GLSL_TYPES = new Set(["float", "bool", "int", "vec2", "vec3", "vec4"]);
const LANES: Record<string, number> = { x: 0, y: 1, z: 2, w: 3 };

/** WGSL's round: halves to even. */
function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x - Math.trunc(x)) === 0.5 ? 2 * Math.round(x / 2) : r;
}

/** The functions defined in `source`, by name. */
export function loadShaderFunctions(
  source: string,
  options: ShaderSimOptions = {},
): Record<string, ShaderFunction> {
  const r = options.float32 ? Math.fround : (x: number) => x;
  const toks = tokenize(source);
  let i = 0;
  const peek = (k = 0) => toks[i + k];
  const next = () => toks[i++]!;
  const expect = (t: string) => {
    const got = next();
    if (got !== t) {
      throw new Error(`shaderSim: expected '${t}', got '${got}' at token ${i}`);
    }
  };

  const fns: Record<string, ShaderFunction> = {};

  const lanewise = (
    a: ShaderValue,
    b: ShaderValue,
    f: (x: number, y: number) => number,
  ): ShaderValue => {
    if (Array.isArray(a) || Array.isArray(b)) {
      const n = Array.isArray(a) ? a.length : (b as number[]).length;
      return Array.from({ length: n }, (_, k) =>
        f(
          Array.isArray(a) ? a[k]! : (a as number),
          Array.isArray(b) ? b[k]! : (b as number),
        ),
      );
    }
    return f(a as number, b as number);
  };
  const map1 = (a: ShaderValue, f: (x: number) => number): ShaderValue =>
    Array.isArray(a) ? a.map(f) : f(a as number);
  const correctly = (f: (x: number) => number) => (x: number) => r(f(x));

  const builtins: Record<string, (...a: ShaderValue[]) => ShaderValue> = {
    abs: (a) => map1(a, Math.abs),
    floor: (a) => map1(a, Math.floor),
    ceil: (a) => map1(a, Math.ceil),
    trunc: (a) => map1(a, Math.trunc),
    round: (a) => map1(a, roundEven),
    sign: (a) => map1(a, (x) => (x > 0 ? 1 : x < 0 ? -1 : 0)),
    sqrt: (a) => map1(a, correctly(Math.sqrt)),
    exp: (a) => map1(a, correctly(Math.exp)),
    log: (a) => map1(a, correctly(Math.log)),
    sin: (a) => map1(a, correctly(Math.sin)),
    cos: (a) => map1(a, correctly(Math.cos)),
    cosh: (a) => map1(a, correctly(Math.cosh)),
    atan: (y, x) =>
      x === undefined
        ? map1(y, correctly(Math.atan))
        : lanewise(y, x, (p, q) => r(Math.atan2(p, q))),
    atan2: (y, x) => lanewise(y, x, (p, q) => r(Math.atan2(p, q))),
    min: (a, b) => lanewise(a, b, Math.min),
    max: (a, b) => lanewise(a, b, Math.max),
    clamp: (x, lo, hi) => lanewise(lanewise(x, lo, Math.max), hi, Math.min),
    select: (f, t, c) => (c ? t : f),
    f32: (a) => a,
    float: (a) => a,
    i32: (a) => Math.trunc(a as number),
    int: (a) => Math.trunc(a as number),
    u32: (a) => Math.trunc(a as number) >>> 0,
  };
  const vector =
    (n: number) =>
    (...args: ShaderValue[]) => {
      const flat = args.flatMap((a) =>
        Array.isArray(a) ? a : [typeof a === "boolean" ? Number(a) : a],
      );
      return flat.length === 1
        ? Array.from({ length: n }, () => flat[0]!)
        : flat;
    };
  for (const [name, n] of [
    ["vec2f", 2],
    ["vec2", 2],
    ["vec3f", 3],
    ["vec3", 3],
    ["vec4f", 4],
    ["vec4", 4],
  ] as const) {
    builtins[name] = vector(n);
  }
  const bitcastF32 = (u: number) => {
    const view = new DataView(new ArrayBuffer(4));
    view.setUint32(0, u >>> 0);
    return view.getFloat32(0);
  };

  // Expressions, lowest precedence first.
  const ternary = (): Expr => {
    const c = or();
    if (peek() !== "?") {
      return c;
    }
    next();
    const t = ternary();
    expect(":");
    const f = ternary();
    return (env) => (c(env) ? t(env) : f(env));
  };
  const or = (): Expr => {
    let a = and();
    while (peek() === "||") {
      next();
      const l = a;
      const b = and();
      a = (env) => Boolean(l(env)) || Boolean(b(env));
    }
    return a;
  };
  const and = (): Expr => {
    let a = bitAnd();
    while (peek() === "&&") {
      next();
      const l = a;
      const b = bitAnd();
      a = (env) => Boolean(l(env)) && Boolean(b(env));
    }
    return a;
  };
  const bitAnd = (): Expr => {
    let a = compare();
    while (peek() === "&") {
      next();
      const l = a;
      const b = compare();
      a = (env) => (l(env) as number) & (b(env) as number);
    }
    return a;
  };
  const COMPARE: Record<string, (x: number, y: number) => boolean> = {
    "<": (x, y) => x < y,
    "<=": (x, y) => x <= y,
    ">": (x, y) => x > y,
    ">=": (x, y) => x >= y,
    "==": (x, y) => x === y,
    "!=": (x, y) => x !== y,
  };
  const compare = (): Expr => {
    const a = shift();
    const op = peek();
    if (op !== undefined && COMPARE[op]) {
      next();
      const b = shift();
      const f = COMPARE[op]!;
      return (env) => f(a(env) as number, b(env) as number);
    }
    return a;
  };
  const shift = (): Expr => {
    let a = sum();
    while (peek() === "<<") {
      next();
      const l = a;
      const b = sum();
      a = (env) => ((l(env) as number) << (b(env) as number)) >>> 0;
    }
    return a;
  };
  const sum = (): Expr => {
    let a = product();
    while (peek() === "+" || peek() === "-") {
      const op = next();
      const l = a;
      const b = product();
      a =
        op === "+"
          ? (env) => lanewise(l(env), b(env), (x, y) => r(x + y))
          : (env) => lanewise(l(env), b(env), (x, y) => r(x - y));
    }
    return a;
  };
  const product = (): Expr => {
    let a = unary();
    while (peek() === "*" || peek() === "/") {
      const op = next();
      const l = a;
      const b = unary();
      a =
        op === "*"
          ? (env) => lanewise(l(env), b(env), (x, y) => r(x * y))
          : (env) => lanewise(l(env), b(env), (x, y) => r(x / y));
    }
    return a;
  };
  const unary = (): Expr => {
    if (peek() === "-") {
      next();
      const a = unary();
      return (env) => map1(a(env), (x) => -x);
    }
    if (peek() === "!") {
      next();
      const a = unary();
      return (env) => !a(env);
    }
    return postfix();
  };
  const postfix = (): Expr => {
    let a = primary();
    while (peek() === ".") {
      next();
      const lanes = [...next()].map((c) => LANES[c]!);
      const v = a;
      a =
        lanes.length === 1
          ? (env) => (v(env) as number[])[lanes[0]!]!
          : (env) => lanes.map((k) => (v(env) as number[])[k]!);
    }
    return a;
  };
  const args = (): Expr[] => {
    expect("(");
    const out: Expr[] = [];
    while (peek() !== ")") {
      out.push(ternary());
      if (peek() === ",") {
        next();
      }
    }
    expect(")");
    return out;
  };
  const primary = (): Expr => {
    const t = next();
    if (t === "(") {
      const e = ternary();
      expect(")");
      return e;
    }
    if (/^\d/.test(t)) {
      const v = r(Number(t.replace(/[uif]$/, "")));
      return () => v;
    }
    if (t === "true" || t === "false") {
      const v = t === "true";
      return () => v;
    }
    if (t === "bitcast") {
      expect("<");
      next();
      expect(">");
      const [a] = args();
      return (env) => bitcastF32(a!(env) as number);
    }
    if (peek() === "(") {
      const as = args();
      return (env) => {
        const values = as.map((a) => a(env));
        const f = fns[t] ?? builtins[t];
        if (!f) {
          throw new Error(`shaderSim: no function '${t}'`);
        }
        return f(...values);
      };
    }
    return (env) => {
      if (!env.has(t)) {
        throw new Error(`shaderSim: no value '${t}'`);
      }
      return env.get(t)!;
    };
  };

  // Statements.
  const block = (): Stmt[] => {
    expect("{");
    const out: Stmt[] = [];
    while (peek() !== "}") {
      out.push(statement());
    }
    expect("}");
    return out;
  };
  const run = (stmts: readonly Stmt[], env: Env) => {
    for (const s of stmts) {
      const done = s(env);
      if (done) {
        return done;
      }
    }
    return undefined;
  };
  const statement = (): Stmt => {
    const t = peek()!;
    if (t === "{") {
      const b = block();
      return (env) => run(b, env);
    }
    if (t === "if") {
      next();
      expect("(");
      const c = ternary();
      expect(")");
      const yes = block();
      let no: Stmt[] = [];
      if (peek() === "else") {
        next();
        no = peek() === "if" ? [statement()] : block();
      }
      return (env) => run(c(env) ? yes : no, env);
    }
    if (t === "return") {
      next();
      const e = ternary();
      expect(";");
      return (env) => ({ value: e(env) });
    }
    if (
      t === "var" ||
      t === "let" ||
      (GLSL_TYPES.has(t) && /^[A-Za-z_]/.test(peek(1) ?? "") && peek(2) !== "(")
    ) {
      next();
      const name = next();
      if (peek() === ":") {
        next();
        next();
      }
      let init: Expr | undefined;
      if (peek() === "=") {
        next();
        init = ternary();
      }
      expect(";");
      return (env) => {
        env.set(name, init ? init(env) : undefined);
        return undefined;
      };
    }
    const name = next();
    expect("=");
    const e = ternary();
    expect(";");
    return (env) => {
      env.set(name, e(env));
      return undefined;
    };
  };

  // Functions: `fn name(a: T, …) -> T { … }` or `T name(T a, …) { … }`.
  while (i < toks.length) {
    const t = peek()!;
    const glsl =
      GLSL_TYPES.has(t) && /^[A-Za-z_]/.test(peek(1) ?? "") && peek(2) === "(";
    if (t !== "fn" && !glsl) {
      next();
      continue;
    }
    next();
    const name = next();
    expect("(");
    const params: string[] = [];
    let part: string[] = [];
    const flush = () => {
      if (part.length > 0) {
        const colon = part.indexOf(":");
        params.push(colon >= 0 ? part[colon - 1]! : part.at(-1)!);
      }
      part = [];
    };
    while (peek() !== ")") {
      const p = next();
      if (p === ",") {
        flush();
      } else {
        part.push(p);
      }
    }
    flush();
    expect(")");
    if (peek() === "->") {
      next();
      next();
    }
    const body = block();
    fns[name] = (...values) => {
      const env: Env = new Map();
      params.forEach((p, k) => env.set(p, values[k]));
      const done = run(body, env);
      if (!done) {
        throw new Error(`shaderSim: '${name}' returned nothing`);
      }
      return done.value;
    };
  }
  return fns;
}
