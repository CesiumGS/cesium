/**
 * The data-resource seam (CS-808): where the engine's reference data comes
 * from. PROJ and its grids (the geoid and VDatum among them), the frames
 * data store, sky packs, the Moon map's tiles and the decoders' WebAssembly
 * are each read by name from a `DataResourceProvider`, so a host can serve
 * them from its own place: signed URLs, its own API, IndexedDB, a bundle on
 * disk, or memory.
 *
 * A provider only finds bytes. It never vouches for them: the engine checks
 * every pin itself, after the read, whatever the provider (the frames
 * store's manifest, PROJ's pinned files, the PROJ-data catalog and each
 * grid's entry in it), so every provider is checked the same way.
 *
 * Three come with the engine:
 *
 * - `HttpDataProvider`: names under a base URL, each request through the
 *   engine's `FetchProvider` (CS-809), so a host's origin rules, proxy,
 *   hooks and credentials apply. A `base` string where an engine call takes
 *   a provider is shorthand for one.
 * - `FileDataProvider`: names under a directory, in Node.
 * - `MemoryDataProvider`: names mapped to bytes, for tests and for data a
 *   host already holds.
 *
 * A name is a relative path of "/"-separated parts. The engine's providers
 * refuse one that could leave their root (an empty part, "." or "..", a
 * backslash, a colon, a control character), and each part is
 * percent-encoded in a URL.
 */

import type { ProviderRequestInit, RequestKind } from "./fetchProvider.ts";
import { engineFetch } from "./requestPath.ts";
import { readWithProgress } from "./readWithProgress.ts";

/** What a read may carry. */
export interface DataReadOptions {
  /** Aborting rejects the read with the signal's reason. */
  readonly signal?: AbortSignal | undefined;
  /**
   * Called as the bytes arrive: 0 once the size is known, then after each
   * part, the last call with the whole length. `total` is the stated size,
   * or undefined when there is none. A callback that throws ends the read
   * with its error (a consumer's size cap).
   */
  readonly onProgress?:
    ((received: number, total: number | undefined) => void) | undefined;
  /**
   * @internal The most bytes the reader takes. A worker's reads pass it to
   * the page (workerData.ts), which stops a longer read there; a consumer
   * caps its own reads through `onProgress`.
   */
  readonly maxBytes?: number | undefined;
}

/**
 * Where the engine reads a data resource from, by name (see the module's
 * header). `read` resolves with the resource's bytes, or rejects: with a
 * `DataResourceError` when it has no such resource, with the signal's
 * reason when aborted.
 */
export interface DataResourceProvider {
  read(name: string, options?: DataReadOptions): Promise<Uint8Array>;
}

/** A provider had no such resource, or refused its name. */
export class DataResourceError extends Error {
  /** The name asked for. */
  readonly resource: string;
  /** The HTTP status, for an `HttpDataProvider`'s refusal. */
  readonly status: number | undefined;
  constructor(resource: string, detail: string, status?: number) {
    super(detail);
    this.name = "DataResourceError";
    this.resource = resource;
    this.status = status;
  }
}

/**
 * Why the engine itself refused or failed a read, for the errors it made:
 * words it chose (a name refused, an open's error code), never a
 * provider's text. A provider's own `DataResourceError` has none.
 */
const reasons = new WeakMap<DataResourceError, string>();

/** A `DataResourceError` the engine made, with its reason. */
function engineError(
  resource: string,
  detail: string,
  reason: string,
  status?: number,
): DataResourceError {
  const error = new DataResourceError(resource, detail, status);
  reasons.set(error, reason);
  return error;
}

/**
 * Error names the engine repeats in a message: the platform's and its own.
 * A provider's error may carry any `name` (a URL, a key, a path).
 */
const SAFE_ERROR_NAMES: ReadonlySet<string> = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "AbortError",
  "TimeoutError",
  "NetworkError",
  "FetchError",
  "DataResourceError",
]);

/**
 * @internal `error`'s name, safe to put in a message: one of the
 * platform's or the engine's own, else "error".
 */
export function errorNameOf(error: unknown): string {
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === "string" && SAFE_ERROR_NAMES.has(name)
    ? name
    : "error";
}

/**
 * @internal A `DataResourceError`'s status, safe to put in a message: a
 * whole number from 100 to 599, else undefined (a provider may set any
 * value there).
 */
export function errorStatusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return error instanceof DataResourceError &&
    typeof status === "number" &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
    ? status
    : undefined;
}

/**
 * @internal Why the engine refused or failed a read, when it made
 * `error` itself ("not a data resource's name", "EACCES", "not a file"):
 * safe to put in a message. Undefined for any other error.
 */
export function dataErrorReason(error: unknown): string | undefined {
  return error instanceof DataResourceError ? reasons.get(error) : undefined;
}

/**
 * Windows's device names, which name a device in any folder, with any
 * extension, and with spaces before it ("con .b").
 */
const DEVICE_NAME =
  /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$|clock\$) *(\.|$)/i;

/**
 * Why `name` is not a data resource's name, or undefined when it is one: a
 * relative path of "/"-separated parts, none empty, "." or "..", none
 * ending in "." or a space or naming a Windows device (CON, NUL, COM1,
 * CONIN$ and the like), with no backslash, colon, control character, "%",
 * "?" or "#". The last three keep a name from meaning anything else in a
 * URL: a host that puts it after its own base can't be led out by an
 * encoding ("%2E%2E") or into a query or fragment. The engine checks every
 * name it reads against this, whatever the provider.
 */
export function dataResourceNameProblem(name: string): string | undefined {
  if (typeof name !== "string" || name === "") {
    return "it is empty";
  }
  // A control character (C0, DEL or C1), a backslash or a colon (a URL's
  // scheme, a Windows drive or stream).
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\\:]/.test(name)) {
    return "it holds a backslash, a colon or a control character";
  }
  // ";" too: servers that read it as a path parameter resolve "..;/x" as
  // "../x".
  if (/[%?#;]/.test(name)) {
    return 'it holds "%", "?", "#" or ";", which a URL reads as more than the name';
  }
  for (const part of name.split("/")) {
    if (part === "" || part === "." || part === "..") {
      return "it is not a relative path of plain parts";
    }
    // Windows drops a trailing dot or space, so "a." would read "a".
    if (/[. ]$/.test(part)) {
      return "a part ends in a dot or a space";
    }
    if (DEVICE_NAME.test(part)) {
      return "a part is a Windows device name";
    }
  }
  return undefined;
}

/** Throws a `DataResourceError` for a name that isn't a data resource's. */
export function checkDataResourceName(name: string): void {
  const problem = dataResourceNameProblem(name);
  if (problem !== undefined) {
    throw engineError(
      String(name),
      `${JSON.stringify(name)} is not a data resource's name: ${problem}`,
      "not a data resource's name",
    );
  }
}

const checkName = checkDataResourceName;

/**
 * The results of single reads by the engine's own providers, made through
 * the seam's wrapper (`checkedDataProvider`): each the only view of a
 * buffer made for that read, which nothing else holds, so a pin check may
 * hash it in place. Tracked per read (per view the wrapper returned), not
 * per buffer: a host provider that hands back an engine provider's bytes
 * gets no such mark, and its bytes are copied.
 */
const freshReads = new WeakSet<Uint8Array>();

/**
 * @internal Bytes a provider returned, as bytes only the engine holds, for
 * a pin check and then use: one fresh read of the engine's own providers as
 * is (once), anything else copied. A view of a SharedArrayBuffer is
 * refused: another thread could change it after the check.
 */
export function ownedBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const shared = (globalThis as { SharedArrayBuffer?: unknown })
    .SharedArrayBuffer as
    (abstract new (...args: never[]) => object) | undefined;
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError(
      "a data provider's read must resolve with a Uint8Array",
    );
  }
  if (shared !== undefined && bytes.buffer instanceof shared) {
    throw new TypeError(
      "a data provider's read resolved with a view of a SharedArrayBuffer",
    );
  }
  if (freshReads.has(bytes)) {
    freshReads.delete(bytes);
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return bytes.slice() as Uint8Array<ArrayBuffer>;
}

/** Whether `value` is a `DataResourceProvider` (an object with `read`). */
export function isDataResourceProvider(
  value: unknown,
): value is DataResourceProvider {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { read?: unknown }).read === "function"
  );
}

/** Every "/"-separated base ends in one. */
const withSlash = (base: string) => (/[\\/]$/.test(base) ? base : `${base}/`);

/** How an `HttpDataProvider` makes a request: `engineFetch`'s signature. */
export type DataRequest = (
  url: string,
  init: ProviderRequestInit,
) => Promise<Response>;

export interface HttpDataProviderOptions {
  /**
   * The kind its requests carry, for a host's hooks and rules (default
   * `"data"`).
   */
  readonly kind?: RequestKind;
  /**
   * @internal Makes its requests (default `engineFetch`, the page's
   * `FetchProvider`). A worker passes its bridge to the page's provider.
   */
  readonly request?: DataRequest;
}

/**
 * Reads names under `base`, a URL ending in "/" (one is added), each request
 * through the engine's `FetchProvider`. A status outside 2xx rejects with a
 * `DataResourceError` holding it.
 */
export class HttpDataProvider implements DataResourceProvider {
  // True private fields: an instance's state can't be reached or forged
  // (`Object.create` of the prototype has none, and its read throws), so
  // a provider the seam trusts as the engine's own reads what it was made
  // with.
  readonly #base: string;
  readonly #kind: RequestKind;
  readonly #request: DataRequest;

  constructor(base: string | URL, options: HttpDataProviderOptions = {}) {
    const text = String(base);
    // A name goes after the base: a query or a fragment would swallow it.
    if (/[?#]/.test(text)) {
      throw new TypeError(
        "HttpDataProvider: a base has no query or fragment (a host whose data needs one supplies its own provider)",
      );
    }
    this.#base = withSlash(text);
    this.#kind = options.kind ?? "data";
    this.#request = options.request ?? engineFetch;
  }

  /** The base URL, ending in "/". */
  get base(): string {
    return this.#base;
  }

  /** The URL `name` is read from. Throws for a name that isn't one. */
  urlOf(name: string): string {
    checkName(name);
    return `${this.#base}${name.split("/").map(encodeURIComponent).join("/")}`;
  }

  async read(name: string, options: DataReadOptions = {}): Promise<Uint8Array> {
    const { signal, onProgress } = options;
    signal?.throwIfAborted();
    const url = this.urlOf(name);
    const response = await this.#request(url, {
      kind: this.#kind,
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw engineError(
        name,
        `${name} returned ${response.status}`,
        `status ${response.status}`,
        response.status,
      );
    }
    const body = new Uint8Array(await readWithProgress(response, onProgress));
    // A plain Response's body is a buffer made for this read. A transport
    // (the FetchProvider's, a host's) may hand back anything else, whose
    // buffer it may keep: a Response-like object, a subclass, or a Response
    // with its own arrayBuffer or body. Copied, so it can't change after a
    // pin check.
    return plainResponse(response) ? body : body.slice();
  }
}

/**
 * Whether `response` is exactly a Response, with the platform's own way to
 * read its body: its prototype is Response's, and it has no own
 * `arrayBuffer`, `body`, `bytes` or `blob`.
 */
function plainResponse(response: Response): boolean {
  if (
    typeof Response === "undefined" ||
    Object.getPrototypeOf(response) !== Response.prototype
  ) {
    return false;
  }
  return !["arrayBuffer", "body", "bytes", "blob"].some((key) =>
    Object.prototype.hasOwnProperty.call(response, key),
  );
}

/** Bytes a `MemoryDataProvider` holds: bytes, a buffer, or text (UTF-8). */
export type DataBytes = Uint8Array | ArrayBuffer | string;

/**
 * Reads names from memory. Each read is a copy, so a consumer can't change
 * what it holds. A name it lacks rejects with a `DataResourceError`.
 */
export class MemoryDataProvider implements DataResourceProvider {
  // A true private field (see HttpDataProvider's).
  readonly #files = new Map<string, Uint8Array>();

  constructor(
    files:
      Readonly<Record<string, DataBytes>> | Iterable<[string, DataBytes]> = {},
  ) {
    const entries =
      Symbol.iterator in files
        ? (files as Iterable<[string, DataBytes]>)
        : Object.entries(files);
    for (const [name, bytes] of entries) {
      this.set(name, bytes);
    }
  }

  /** Holds `bytes` as `name`, replacing what it held. */
  set(name: string, bytes: DataBytes): this {
    checkName(name);
    this.#files.set(
      name,
      typeof bytes === "string"
        ? new TextEncoder().encode(bytes)
        : new Uint8Array(
            bytes instanceof Uint8Array ? bytes.slice() : bytes.slice(0),
          ),
    );
    return this;
  }

  /** Forgets `name`. */
  delete(name: string): boolean {
    return this.#files.delete(name);
  }

  async read(name: string, options: DataReadOptions = {}): Promise<Uint8Array> {
    const { signal, onProgress } = options;
    signal?.throwIfAborted();
    checkName(name);
    const bytes = this.#files.get(name);
    if (!bytes) {
      throw engineError(
        name,
        `there is no ${name} in memory`,
        "no such file",
        404,
      );
    }
    onProgress?.(0, bytes.byteLength);
    onProgress?.(bytes.byteLength, bytes.byteLength);
    return bytes.slice();
  }
}

// ---- Node -----------------------------------------------------------------

/** The parts of Node the file provider uses (the declaration build has no Node types). */
/** Stats read as BigInt: an inode number may be past 2^53. */
interface NodeStats {
  readonly size: bigint;
  readonly dev: bigint;
  readonly ino: bigint;
  isFile(): boolean;
}
interface NodeFileHandle {
  readonly fd: number;
  stat(options: { bigint: true }): Promise<NodeStats>;
  readFile(options?: { signal?: AbortSignal }): Promise<Uint8Array>;
  close(): Promise<void>;
}
interface NodeFs {
  open(path: string, flags: number): Promise<NodeFileHandle>;
  realpath(path: string): Promise<string>;
  readlink(path: string): Promise<string>;
  stat(path: string, options: { bigint: true }): Promise<NodeStats>;
  readonly constants: {
    readonly O_RDONLY: number;
    /** POSIX only. */
    readonly O_NOFOLLOW?: number;
  };
}
interface NodePath {
  join(...parts: string[]): string;
  resolve(path: string): string;
  readonly sep: string;
}
interface NodeUrl {
  fileURLToPath(url: string): string;
}

// A variable specifier keeps bundlers from resolving the Node modules.
const nodeImport = <T>(name: string): Promise<T> =>
  import(/* @vite-ignore */ name) as Promise<T>;

/**
 * Reads names under `root`, a directory (a path or file: URL), in Node. A
 * symbolic link is followed only to a file inside the directory: one that
 * leaves it is refused. A name with no file rejects with a
 * `DataResourceError`, which names the resource, never a path.
 *
 * Where the system says where an open file is (Linux's /proc), that is
 * checked, so a link swapped in after the check can't put the read outside
 * the directory. Elsewhere (macOS, Windows) Node has no path for an open
 * file: the path is resolved again after the open and must be inside and
 * the same file (device and inode), which narrows that window but doesn't
 * close it. What remains is a read of a file outside the directory that
 * this process may read: a writer with access inside the directory must
 * win three swaps in order (a link in place for the open, the folder back
 * for the second resolve, the link again before its stat). The bytes it
 * gets still face that resource's pin or format check.
 */
export class FileDataProvider implements DataResourceProvider {
  // A true private field (see HttpDataProvider's).
  readonly #root: string;

  constructor(root: string | URL) {
    this.#root = String(root);
  }

  /** The directory, as given (a path or file: URL). */
  get root(): string {
    return this.#root;
  }

  /** The directory, as an absolute path. */
  private async directory(): Promise<string> {
    const { resolve } = await nodeImport<NodePath>("node:path");
    return resolve(
      this.#root.startsWith("file:")
        ? (await nodeImport<NodeUrl>("node:url")).fileURLToPath(this.#root)
        : this.#root,
    );
  }

  /** The path `name` is read from. Throws for a name that isn't one. */
  async pathOf(name: string): Promise<string> {
    checkName(name);
    const { join } = await nodeImport<NodePath>("node:path");
    return join(await this.directory(), ...name.split("/"));
  }

  async read(name: string, options: DataReadOptions = {}): Promise<Uint8Array> {
    const { signal, onProgress } = options;
    signal?.throwIfAborted();
    const path = await this.pathOf(name);
    const fs = await nodeImport<NodeFs>("node:fs/promises");
    const { sep } = await nodeImport<NodePath>("node:path");
    const leaves = () =>
      engineError(
        name,
        `${name} is a link that leaves the provider's directory`,
        "a link that leaves the provider's directory",
      );
    // Every failure from here names the resource, never a path: an error
    // from Node (ENOENT, EACCES, ELOOP) says where it looked.
    const failed = (error: unknown): DataResourceError => {
      if (error instanceof DataResourceError) {
        return error;
      }
      const code = (error as { code?: string }).code;
      if (code === "ENOENT") {
        return engineError(name, `there is no ${name}`, "no such file", 404);
      }
      // Node's own code (EACCES, ELOOP), or a safe name.
      const reason =
        typeof code === "string" && /^E[A-Z0-9]+$/.test(code)
          ? code
          : errorNameOf(error);
      return engineError(
        name,
        `${name} could not be opened (${reason})`,
        reason,
      );
    };
    let handle: NodeFileHandle;
    let stats: NodeStats;
    try {
      const inside = await fs.realpath(await this.directory());
      const within = (real: string) =>
        real.startsWith(inside.endsWith(sep) ? inside : `${inside}${sep}`);
      // Where the path really is, links followed: it must stay inside the
      // directory, and that is what is opened, refusing a link there now.
      const real = await fs.realpath(path);
      if (!within(real)) {
        throw leaves();
      }
      const { O_RDONLY, O_NOFOLLOW = 0 } = fs.constants;
      handle = await fs.open(real, O_RDONLY | O_NOFOLLOW);
      try {
        stats = await handle.stat({ bigint: true });
        // Where the open file is, by its descriptor, where the system
        // says (Linux's /proc): no path is resolved again, so no swap
        // can come between. Elsewhere Node has no path for a descriptor:
        // the path is resolved again and must be inside, the same file
        // (device and inode) as the one open.
        const opened = await fs
          .readlink(`/proc/self/fd/${handle.fd}`)
          .catch(() => undefined);
        if (opened !== undefined) {
          if (!within(opened)) {
            throw leaves();
          }
        } else {
          const again = await fs.realpath(path);
          const there = await fs.stat(again, { bigint: true });
          if (
            !within(again) ||
            there.dev !== stats.dev ||
            there.ino !== stats.ino
          ) {
            throw leaves();
          }
        }
      } catch (error) {
        await handle.close();
        throw error;
      }
    } catch (error) {
      throw failed(error);
    }
    try {
      if (!stats.isFile()) {
        throw engineError(name, `${name} is not a file`, "not a file");
      }
      const size = Number(stats.size);
      // Reported before the read, so a consumer's size cap stops it there.
      onProgress?.(0, size);
      const read = await handle.readFile(signal ? { signal } : {});
      const bytes = new Uint8Array(
        read.buffer,
        read.byteOffset,
        read.byteLength,
      );
      onProgress?.(
        bytes.byteLength,
        bytes.byteLength <= size ? size : undefined,
      );
      return bytes;
    } catch (error) {
      if (signal?.aborted || error instanceof DataResourceError) {
        throw error;
      }
      // A consumer's cap from onProgress keeps its own error.
      if (!(error as { code?: string }).code) {
        throw error;
      }
      throw failed(error);
    } finally {
      await handle.close();
    }
  }
}

// ---- For the engine's loaders ---------------------------------------------

const checked = new WeakMap<DataResourceProvider, DataResourceProvider>();
/** The wrappers `checkedDataProvider` made: never wrapped again. */
const wrappers = new WeakSet<DataResourceProvider>();

/**
 * Each engine class's own `read`, as this module defined it: a read changed
 * on a class later (patched on its prototype) isn't the engine's.
 */
const ORIGINAL_READS = new Map<unknown, unknown>([
  [HttpDataProvider.prototype, HttpDataProvider.prototype.read],
  [FileDataProvider.prototype, FileDataProvider.prototype.read],
  [MemoryDataProvider.prototype, MemoryDataProvider.prototype.read],
]);

/**
 * Whether `provider` is, at this read, one of the engine's own: exactly an
 * instance of its classes, with their `read` (not a subclass's, nor one
 * set on the instance).
 */
function engineOwn(provider: DataResourceProvider): boolean {
  const kind = Object.getPrototypeOf(provider) as unknown;
  const original = ORIGINAL_READS.get(kind);
  return (
    original !== undefined &&
    provider.read === original &&
    !Object.prototype.hasOwnProperty.call(provider, "read")
  );
}

/**
 * @internal `provider` behind the seam's name check: every name is checked
 * (`dataResourceNameProblem`) before `provider` sees it, whoever wrote the
 * provider, the engine's own included (a `read` can be replaced on any
 * object). The same provider gives the same wrapper. A read by one of the
 * engine's own providers, as it is at that read, is marked fresh for
 * `ownedBytes`; any other provider's bytes are copied there.
 */
export function checkedDataProvider(
  provider: DataResourceProvider,
): DataResourceProvider {
  // A wrapper already checks and marks: wrapping it again would clear the
  // mark its own read set.
  if (wrappers.has(provider)) {
    return provider;
  }
  let wrapper = checked.get(provider);
  if (!wrapper) {
    wrapper = {
      read: async (name, options) => {
        checkName(name);
        const own = engineOwn(provider);
        const bytes = await provider.read(name, options);
        if (
          own &&
          bytes instanceof Uint8Array &&
          bytes.byteOffset === 0 &&
          bytes.byteLength === bytes.buffer.byteLength
        ) {
          freshReads.add(bytes);
        } else if (bytes instanceof Uint8Array) {
          // Another provider's result is never fresh, even a view an
          // engine provider's read marked that it passed on: it may hold it.
          freshReads.delete(bytes);
        }
        return bytes;
      },
    };
    checked.set(provider, wrapper);
    wrappers.add(wrapper);
  }
  return wrapper;
}

/**
 * @internal `source` as a provider the engine reads through: a provider
 * behind the name check (`checkedDataProvider`); a base string as a URL,
 * an `HttpDataProvider` (with `options`), except a `file:` URL, which in
 * Node is a `FileDataProvider` over that directory.
 */
export function dataProviderOf(
  source: string | URL | DataResourceProvider,
  options?: HttpDataProviderOptions,
): DataResourceProvider {
  if (isDataResourceProvider(source)) {
    return checkedDataProvider(source);
  }
  const text = String(source);
  return checkedDataProvider(
    text.startsWith("file:")
      ? new FileDataProvider(text)
      : new HttpDataProvider(text, options),
  );
}

const providerIds = new WeakMap<DataResourceProvider, number>();
let nextProviderId = 1;

/**
 * @internal A key that names `source` for a loader's caches: a base URL by
 * itself (with a trailing "/"), a provider by its identity.
 */
export function dataSourceKey(
  source: string | URL | DataResourceProvider,
): string {
  if (!isDataResourceProvider(source)) {
    return `url:${withSlash(String(source))}`;
  }
  let id = providerIds.get(source);
  if (id === undefined) {
    id = nextProviderId++;
    providerIds.set(source, id);
  }
  return `provider:${id}`;
}
