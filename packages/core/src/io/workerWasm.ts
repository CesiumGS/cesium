/**
 * One compile of a WebAssembly module for all of a pool's workers (CS-2004):
 * `DecoderContext.wasmModule`. A decoder (cesium-runtime's job types) asks
 * for a module by URL with the function that would compile it; the first
 * ask on the pool compiles it on its worker and hands the compiled
 * `WebAssembly.Module` to the page, and every later ask, from any job type
 * on any of the pool's workers, gets that one module. A module posted
 * between a page's workers shares its compiled code, so each worker holds
 * its own instances and memory, and not its own copy of the code.
 *
 * The worker still fetches the bytes itself, through its job's context, so
 * the page's rules, hooks and credentials apply as before; the page only
 * keeps the compiled result. Its cache is the pool's, keyed by URL: one
 * engine's workers never get another engine's module.
 *
 * Worker to page: `{ wasmModule: n, url }` asks; `{ wasmModuleOffer: n, url,
 * module }` hands over a module the worker compiled, and `{ wasmModuleFailed:
 * n, url }` says its compile failed. Page to worker: `{ wasmModuleReply: n,
 * module }`, or `{ wasmModuleReply: n, compile: true }`: compile it yourself
 * and offer it. While one worker compiles, the others' asks wait for its
 * offer; if it fails, or the worker ends first, each waiting ask is told to
 * compile, and the first offer after that is kept.
 *
 * This module imports nothing, so a test can run its worker half on a Node
 * worker thread.
 */

/** A worker's message about a module. */
export type WorkerWasmMessage =
  | { readonly wasmModule: number; readonly url: string }
  | {
      readonly wasmModuleOffer: number;
      readonly url: string;
      readonly module: WebAssembly.Module;
    }
  | { readonly wasmModuleFailed: number; readonly url: string };

/** The page's answer to an ask. */
export type WasmModuleReply =
  | { readonly wasmModuleReply: number; readonly module: WebAssembly.Module }
  | { readonly wasmModuleReply: number; readonly compile: true };

/** Whether a worker's message is one of these. */
export function isWorkerWasmMessage(data: unknown): data is WorkerWasmMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    ("wasmModule" in data ||
      "wasmModuleOffer" in data ||
      "wasmModuleFailed" in data)
  );
}

// ---- Page side ------------------------------------------------------------

interface Entry {
  module?: WebAssembly.Module;
  /** The worker compiling it, while one is, and the asks that wait. */
  compiling?: {
    readonly worker: number;
    readonly waiting: Array<(reply: WasmModuleReply) => void>;
    readonly ids: number[];
  };
}

/** A pool's compiled modules, by URL, and the asks that wait on a compile. */
export class WasmModuleServer {
  private readonly entries = new Map<string, Entry>();

  /** Serves worker `worker`'s message; `reply` posts to that worker. */
  serve(
    worker: number,
    message: WorkerWasmMessage,
    reply: (r: WasmModuleReply) => void,
  ): void {
    if ("wasmModule" in message) {
      const id = message.wasmModule;
      const entry = this.entry(message.url);
      if (entry.module) {
        reply({ wasmModuleReply: id, module: entry.module });
      } else if (entry.compiling) {
        entry.compiling.waiting.push(reply);
        entry.compiling.ids.push(id);
      } else {
        entry.compiling = { worker, waiting: [], ids: [] };
        reply({ wasmModuleReply: id, compile: true });
      }
      return;
    }
    if ("wasmModuleOffer" in message) {
      const entry = this.entry(message.url);
      // The first module offered is kept; a later one (after a failed
      // compile sent several workers to compile) is dropped.
      if (!entry.module && message.module instanceof WebAssembly.Module) {
        entry.module = message.module;
      }
      this.release(entry, (id) =>
        entry.module
          ? { wasmModuleReply: id, module: entry.module }
          : { wasmModuleReply: id, compile: true },
      );
      return;
    }
    const entry = this.entries.get(message.url);
    if (entry?.compiling?.worker === worker) {
      this.release(entry, (id) => ({ wasmModuleReply: id, compile: true }));
    }
  }

  /** Worker `worker` ended: the asks waiting on its compile compile themselves. */
  workerLost(worker: number): void {
    for (const entry of this.entries.values()) {
      if (entry.compiling?.worker === worker) {
        this.release(entry, (id) => ({ wasmModuleReply: id, compile: true }));
      }
    }
  }

  /** Forgets every module (the pool ended). */
  clear(): void {
    this.entries.clear();
  }

  private entry(url: string): Entry {
    let entry = this.entries.get(url);
    if (!entry) {
      entry = {};
      this.entries.set(url, entry);
    }
    return entry;
  }

  private release(entry: Entry, answer: (id: number) => WasmModuleReply): void {
    const compiling = entry.compiling;
    entry.compiling = undefined;
    compiling?.waiting.forEach((reply, i) => reply(answer(compiling.ids[i]!)));
  }
}

// ---- Worker side ----------------------------------------------------------

/** A worker's asks for compiled modules, and the page's answers. */
export class WorkerWasmModules {
  private readonly post: (message: WorkerWasmMessage) => void;
  private readonly modules = new Map<string, Promise<WebAssembly.Module>>();
  private readonly pending = new Map<
    number,
    (reply: WasmModuleReply) => void
  >();
  private next = 1;

  /** `post` sends a message to the page. */
  constructor(post: (message: WorkerWasmMessage) => void) {
    // A plain field, not a parameter property: Node's type stripping runs this file.
    this.post = post;
  }

  /**
   * The module at `url`, compiled once for the pool: the page's, or
   * `compile`'s when the page asks this worker to compile it. One ask per
   * URL per worker; a failed one is forgotten, so the next job asks again.
   */
  get(
    url: string,
    compile: () => Promise<WebAssembly.Module>,
  ): Promise<WebAssembly.Module> {
    let module = this.modules.get(url);
    if (!module) {
      module = this.ask(url, compile);
      this.modules.set(url, module);
      const asked = module;
      asked.catch(() => {
        if (this.modules.get(url) === asked) {
          this.modules.delete(url);
        }
      });
    }
    return module;
  }

  /** Settles the ask a reply names; whether the message was one. */
  settle(data: unknown): boolean {
    if (
      typeof data !== "object" ||
      data === null ||
      !("wasmModuleReply" in data)
    ) {
      return false;
    }
    const reply = data as WasmModuleReply;
    const resolve = this.pending.get(reply.wasmModuleReply);
    this.pending.delete(reply.wasmModuleReply);
    resolve?.(reply);
    return true;
  }

  private async ask(
    url: string,
    compile: () => Promise<WebAssembly.Module>,
  ): Promise<WebAssembly.Module> {
    const id = this.next++;
    const reply = await new Promise<WasmModuleReply>((resolve) => {
      this.pending.set(id, resolve);
      this.post({ wasmModule: id, url });
    });
    if ("module" in reply) {
      return reply.module;
    }
    try {
      const module = await compile();
      this.post({ wasmModuleOffer: id, url, module });
      return module;
    } catch (error) {
      this.post({ wasmModuleFailed: id, url });
      throw error;
    }
  }
}
