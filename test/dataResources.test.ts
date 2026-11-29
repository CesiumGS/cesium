// The data-resource seam (CS-808): the engine's three providers, each with
// no network. The HTTP provider's requests go through `FetchProvider`
// (CS-809), shown with a provider whose transport serves memory.
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DataResourceError,
  FileDataProvider,
  HttpDataProvider,
  MemoryDataProvider,
  dataResourceNameProblem,
  isDataResourceProvider,
  checkedDataProvider,
  dataProviderOf,
  dataSourceKey,
  ownedBytes,
  type DataResourceProvider,
} from "../packages/core/src/io/dataResources.ts";
import {
  FetchProvider,
  type OutgoingRequest,
} from "../packages/core/src/io/fetchProvider.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

const BAD_NAMES = [
  "",
  "/abs",
  "a//b",
  "../up",
  "a/../b",
  "./a",
  "a/.",
  "a\\b",
  "C:/x",
  "http://host/x",
  "a\u0000b",
  "a\nb",
  // Windows reads these as other names, or as devices.
  "a.",
  "dir./x",
  "a ",
  "CON",
  "nul.txt",
  "sub/COM1",
  "lpt9.log",
  "aux",
  "CONIN$",
  "conout$.txt",
  "clock$",
  "con .b",
  "nul  .txt",
  // A URL would read these as more than the name.
  "%2E%2E/%2E%2E/secret",
  "%252e%252e/x",
  "a?x",
  "a#x",
  // Servers that read ";" as a path parameter resolve "..;/x" as "../x".
  "..;/secret",
  "a;b",
];

describe("data resource names", () => {
  it("accepts relative paths of plain parts", () => {
    for (const name of [
      "proj.db",
      "proj/proj.db",
      "EOP-All.csv",
      "a b$c",
      "con1",
    ]) {
      expect(dataResourceNameProblem(name)).toBeUndefined();
    }
  });

  it("refuses a name that could leave a provider's root", () => {
    for (const name of BAD_NAMES) {
      expect(dataResourceNameProblem(name), JSON.stringify(name)).toBeDefined();
    }
  });
});

describe("MemoryDataProvider", () => {
  it("reads a copy of what it holds, reporting progress", async () => {
    const provider = new MemoryDataProvider({ "a.bin": bytes("abc") });
    const calls: [number, number | undefined][] = [];
    const first = await provider.read("a.bin", {
      onProgress: (r, t) => calls.push([r, t]),
    });
    first[0] = 0;
    expect(text(await provider.read("a.bin"))).toBe("abc");
    expect(calls).toEqual([
      [0, 3],
      [3, 3],
    ]);
  });

  it("rejects a missing name with a DataResourceError", async () => {
    const error = await new MemoryDataProvider()
      .read("nope")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataResourceError);
    expect((error as DataResourceError).resource).toBe("nope");
  });

  it("refuses bad names, and stops when aborted", async () => {
    const provider = new MemoryDataProvider({ a: "x" });
    for (const name of BAD_NAMES) {
      await expect(provider.read(name)).rejects.toBeInstanceOf(
        DataResourceError,
      );
    }
    const abort = new AbortController();
    abort.abort(new Error("stop"));
    await expect(provider.read("a", { signal: abort.signal })).rejects.toThrow(
      "stop",
    );
  });

  it("stops at a progress callback's throw (a consumer's size cap)", async () => {
    const provider = new MemoryDataProvider({ big: new Uint8Array(100) });
    await expect(
      provider.read("big", {
        onProgress: (_r, total) => {
          if (total! > 10) {
            throw new Error("too big");
          }
        },
      }),
    ).rejects.toThrow("too big");
  });
});

describe("HttpDataProvider", () => {
  let previous: FetchProvider;
  let seen: OutgoingRequest[];
  const served: Record<string, Uint8Array> = {
    "/store/a.bin": bytes("abc"),
    "/store/sub/x%20y.txt": bytes("spaced"),
  };

  beforeEach(() => {
    previous = FetchProvider.default;
    seen = [];
    FetchProvider.default = new FetchProvider({
      onRequest: (request) => {
        seen.push(request);
      },
      transport: async (url) => {
        const body = served[String(url)];
        return body
          ? new Response(body.slice(), {
              headers: { "Content-Length": String(body.byteLength) },
            })
          : new Response("missing", { status: 404 });
      },
    });
  });
  afterEach(() => {
    FetchProvider.default = previous;
  });

  it("reads through the page's FetchProvider, as kind data", async () => {
    const provider = new HttpDataProvider("/store");
    expect(provider.base).toBe("/store/");
    expect(text(await provider.read("a.bin"))).toBe("abc");
    expect(seen.map((r) => [r.url, r.kind])).toEqual([
      ["/store/a.bin", "data"],
    ]);
  });

  it("percent-encodes each part of a name", async () => {
    const provider = new HttpDataProvider("/store/");
    expect(text(await provider.read("sub/x y.txt"))).toBe("spaced");
  });

  it("rejects a status outside 2xx with a DataResourceError holding it, naming only the name", async () => {
    const error = await new HttpDataProvider("/store/")
      .read("none")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataResourceError);
    expect((error as DataResourceError).status).toBe(404);
    expect((error as DataResourceError).resource).toBe("none");
    expect((error as Error).message).toBe("none returned 404");
  });

  it("refuses a base with a query or a fragment, which would swallow the name", () => {
    expect(() => new HttpDataProvider("/store/?sig=secret")).toThrow(
      /no query or fragment/,
    );
    expect(() => new HttpDataProvider("https://x.test/d/#f")).toThrow(
      /no query or fragment/,
    );
  });

  it("refuses a bad name before any request", async () => {
    const provider = new HttpDataProvider("/store/");
    for (const name of BAD_NAMES) {
      await expect(provider.read(name)).rejects.toBeInstanceOf(
        DataResourceError,
      );
    }
    expect(seen).toEqual([]);
  });

  it("makes its requests with a given request function (a worker's bridge)", async () => {
    const urls: string[] = [];
    const provider = new HttpDataProvider("https://x.test/d/", {
      kind: "asset",
      request: async (url, init) => {
        urls.push(`${init.kind} ${url}`);
        return new Response("ok");
      },
    });
    expect(text(await provider.read("f"))).toBe("ok");
    expect(urls).toEqual(["asset https://x.test/d/f"]);
    expect(seen).toEqual([]);
  });
});

describe("FileDataProvider", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cesium-data-"));
    mkdirSync(join(dir, "sub"));
    writeFileSync(join(dir, "sub", "f.txt"), "file bytes");
    writeFileSync(join(dir, "..", `outside-${process.pid}.txt`), "no");
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(join(dir, "..", `outside-${process.pid}.txt`), { force: true });
  });

  it("reads names under its directory, by path or file: URL", async () => {
    for (const root of [dir, pathToFileURL(`${dir}/`).href]) {
      const calls: [number, number | undefined][] = [];
      const read = await new FileDataProvider(root).read("sub/f.txt", {
        onProgress: (r, t) => calls.push([r, t]),
      });
      expect(text(read)).toBe("file bytes");
      expect(calls).toEqual([
        [0, 10],
        [10, 10],
      ]);
    }
  });

  it("names only the resource when a file can't be opened", async () => {
    const locked = join(dir, "sub", "locked.txt");
    writeFileSync(locked, "x");
    chmodSync(locked, 0o000);
    try {
      const error = (await new FileDataProvider(dir)
        .read("sub/locked.txt")
        .catch((e: unknown) => e)) as DataResourceError;
      expect(error).toBeInstanceOf(DataResourceError);
      expect(error.message).toBe("sub/locked.txt could not be opened (EACCES)");
      expect(error.message).not.toContain(dir);
    } finally {
      chmodSync(locked, 0o600);
    }
  });

  it("rejects a missing file with a DataResourceError", async () => {
    await expect(new FileDataProvider(dir).read("none")).rejects.toThrow(
      DataResourceError,
    );
  });

  it("never reads outside its directory", async () => {
    const provider = new FileDataProvider(join(dir, "sub"));
    for (const name of [`../outside-${process.pid}.txt`, ...BAD_NAMES]) {
      await expect(provider.read(name)).rejects.toBeInstanceOf(
        DataResourceError,
      );
    }
  });

  it("stops before reading when a progress callback refuses the size", async () => {
    const calls: [number, number | undefined][] = [];
    await expect(
      new FileDataProvider(dir).read("sub/f.txt", {
        onProgress: (received, total) => {
          calls.push([received, total]);
          throw new Error("capped");
        },
      }),
    ).rejects.toThrow("capped");
    // Refused at its stated size, with no byte read.
    expect(calls).toEqual([[0, 10]]);
  });
});

describe("the loaders' helpers", () => {
  it("takes a provider behind the check, and a base URL over HTTP", async () => {
    const memory = new MemoryDataProvider({ a: "mem" });
    const wrapped = dataProviderOf(memory);
    expect(wrapped).not.toBe(memory);
    expect(text(await wrapped.read("a"))).toBe("mem");
    const previous = FetchProvider.default;
    const urls: string[] = [];
    FetchProvider.default = new FetchProvider({
      transport: async (url) => {
        urls.push(String(url));
        return new Response("http");
      },
    });
    try {
      expect(text(await dataProviderOf("/base").read("f"))).toBe("http");
    } finally {
      FetchProvider.default = previous;
    }
    expect(urls).toEqual(["/base/f"]);
    expect(isDataResourceProvider({ read: () => {} })).toBe(true);
    expect(isDataResourceProvider({ leapSeconds: 1 })).toBe(false);
  });

  it("keys a base URL by itself and a provider by its identity", () => {
    const a: DataResourceProvider = new MemoryDataProvider();
    const b: DataResourceProvider = new MemoryDataProvider();
    expect(dataSourceKey("/x")).toBe(dataSourceKey("/x/"));
    expect(dataSourceKey(a)).toBe(dataSourceKey(a));
    expect(dataSourceKey(a)).not.toBe(dataSourceKey(b));
    expect(dataSourceKey(a)).not.toBe(dataSourceKey("/x/"));
  });
});

describe("the seam's name check (CS-808)", () => {
  it("checks every name before a host's provider sees it", async () => {
    const seen: string[] = [];
    const host: DataResourceProvider = {
      read: async (name) => {
        seen.push(name);
        return bytes(name);
      },
    };
    const checked = checkedDataProvider(host);
    for (const name of BAD_NAMES) {
      await expect(checked.read(name)).rejects.toBeInstanceOf(
        DataResourceError,
      );
    }
    // Encodings that a host's URL parser would read as more than a name.
    for (const name of [
      "%2E%2E/%2E%2E/secret",
      "a%2F..%2Fx",
      "%252e%252e/x",
      "a?x",
      "a#x",
    ]) {
      await expect(checked.read(name), name).rejects.toBeInstanceOf(
        DataResourceError,
      );
    }
    expect(text(await checked.read("ok/name.bin"))).toBe("ok/name.bin");
    expect(seen).toEqual(["ok/name.bin"]);
    // One wrapper per provider, so caches keyed by it still meet.
    expect(checkedDataProvider(host)).toBe(checked);
    expect(dataProviderOf(host)).toBe(checked);
  });

  it("checks names for the engine's own providers too, read replaced or not", async () => {
    const seen: string[] = [];
    const http = new HttpDataProvider("https://x.test/");
    http.read = async (name: string) => {
      seen.push(name);
      return new Uint8Array();
    };
    await expect(
      checkedDataProvider(http).read("%2E%2E/x"),
    ).rejects.toBeInstanceOf(DataResourceError);
    const memory = new MemoryDataProvider();
    const spy = vi.spyOn(memory, "read");
    await expect(
      checkedDataProvider(memory).read("a?b"),
    ).rejects.toBeInstanceOf(DataResourceError);
    expect(seen).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    // Even a read changed on the class itself: the seam checks first.
    const original = MemoryDataProvider.prototype.read;
    const patched = vi.fn(async () => new Uint8Array());
    MemoryDataProvider.prototype.read = patched;
    try {
      await expect(
        checkedDataProvider(new MemoryDataProvider()).read("%2E%2E/x"),
      ).rejects.toBeInstanceOf(DataResourceError);
    } finally {
      MemoryDataProvider.prototype.read = original;
    }
    expect(patched).not.toHaveBeenCalled();
  });

  it("checks names for a subclass of the engine's providers that overrides read", async () => {
    const seen: string[] = [];
    class Loose extends MemoryDataProvider {
      override async read(name: string) {
        seen.push(name);
        return new Uint8Array();
      }
    }
    const checked = checkedDataProvider(new Loose());
    await expect(checked.read("../x")).rejects.toBeInstanceOf(
      DataResourceError,
    );
    expect(seen).toEqual([]);
  });

  it("reads a file: URL base from a directory", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cesium-fileurl-"));
    try {
      writeFileSync(join(dir, "f.txt"), "on disk");
      const provider = dataProviderOf(pathToFileURL(`${dir}/`).href);
      expect(text(await provider.read("f.txt"))).toBe("on disk");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("bytes only the engine holds (CS-808)", () => {
  it("copies a host's bytes, so a change after the read can't reach them", () => {
    const host = new Uint8Array([1, 2, 3]);
    const owned = ownedBytes(host);
    host[0] = 9;
    expect([...owned]).toEqual([1, 2, 3]);
    // A view of part of a buffer is copied too.
    const part = new Uint8Array(new ArrayBuffer(8), 2, 3);
    expect(ownedBytes(part).buffer.byteLength).toBe(3);
  });

  it("takes one read of an engine provider through the seam as it is, once", async () => {
    const read = await checkedDataProvider(
      new MemoryDataProvider({ a: "abc" }),
    ).read("a");
    expect(ownedBytes(read)).toBe(read);
    // A second use isn't fresh any more: it is copied.
    expect(ownedBytes(read)).not.toBe(read);
    // Read directly, not through the seam: copied.
    const direct = await new MemoryDataProvider({ a: "abc" }).read("a");
    expect(ownedBytes(direct)).not.toBe(direct);
  });

  it("treats an engine provider whose read was replaced as a host's: its bytes are copied", async () => {
    const kept = new Uint8Array([1, 2, 3]);
    const memory = new MemoryDataProvider();
    memory.read = async () => kept;
    const read = await checkedDataProvider(memory).read("a");
    expect(ownedBytes(read)).not.toBe(kept);
  });

  it("copies bytes a host hands back from an engine provider (freshness is per read)", async () => {
    const engine = new MemoryDataProvider({ a: "abc" });
    let kept: Uint8Array | undefined;
    const host = checkedDataProvider({
      read: async (name) => {
        kept = await checkedDataProvider(engine).read(name);
        return kept;
      },
    });
    const read = await host.read("a");
    const owned = ownedBytes(read);
    expect(owned).not.toBe(kept);
    kept![0] = 0x7a;
    expect(text(owned)).toBe("abc");
  });

  it("refuses a view of a SharedArrayBuffer, and what isn't bytes", () => {
    expect(() => ownedBytes(new Uint8Array(new SharedArrayBuffer(4)))).toThrow(
      /SharedArrayBuffer/,
    );
    expect(() => ownedBytes("abc" as unknown as Uint8Array)).toThrow(
      /Uint8Array/,
    );
  });
});

describe("FileDataProvider and symbolic links", () => {
  let dir: string;
  let outside: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cesium-links-"));
    outside = mkdtempSync(join(tmpdir(), "cesium-outside-"));
    writeFileSync(join(dir, "real.txt"), "inside");
    writeFileSync(join(outside, "secret.txt"), "outside");
    symlinkSync(join(dir, "real.txt"), join(dir, "in.txt"));
    symlinkSync(join(outside, "secret.txt"), join(dir, "out.txt"));
    symlinkSync(outside, join(dir, "away"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("follows a link that stays in the directory", async () => {
    expect(text(await new FileDataProvider(dir).read("in.txt"))).toBe("inside");
  });

  it("refuses a link, to a file or a folder, that leaves it", async () => {
    const provider = new FileDataProvider(dir);
    for (const name of ["out.txt", "away/secret.txt"]) {
      await expect(provider.read(name)).rejects.toThrow(
        /leaves the provider's directory/,
      );
    }
  });
});

describe("the merge round's seam checks (CS-808)", () => {
  it("doesn't trust a read patched on an engine class: its bytes are copied", async () => {
    const kept = new Uint8Array([1, 2, 3]);
    const original = MemoryDataProvider.prototype.read;
    MemoryDataProvider.prototype.read = async () => kept;
    try {
      const read = await checkedDataProvider(new MemoryDataProvider()).read(
        "a",
      );
      expect(ownedBytes(read)).not.toBe(kept);
    } finally {
      MemoryDataProvider.prototype.read = original;
    }
  });

  it("copies a body a transport hands back in a Response-like object", async () => {
    const kept = new Uint8Array([7, 8, 9]);
    const provider = new HttpDataProvider("https://x.test/", {
      request: async () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers(),
          body: null,
          arrayBuffer: async () => kept.buffer,
        }) as unknown as Response,
    });
    const read = await checkedDataProvider(provider).read("f");
    const owned = ownedBytes(read);
    kept[0] = 0;
    expect([...owned]).toEqual([7, 8, 9]);
    // A real Response's body is its own: not copied again.
    const real = new HttpDataProvider("https://x.test/", {
      request: async () => new Response(new Uint8Array([1])),
    });
    const fresh = await checkedDataProvider(real).read("f");
    expect(ownedBytes(fresh)).toBe(fresh);
  });

  it("never wraps a wrapper, so a fresh read stays fresh", async () => {
    const inner = checkedDataProvider(new MemoryDataProvider({ a: "abc" }));
    const outer = checkedDataProvider(inner);
    expect(outer).toBe(inner);
    const read = await outer.read("a");
    expect(ownedBytes(read)).toBe(read);
  });

  it("names only the resource when its directory is missing", async () => {
    const missing = join(tmpdir(), `cesium-missing-${process.pid}-dir`);
    const error = (await new FileDataProvider(missing)
      .read("x.bin")
      .catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(DataResourceError);
    expect(error.message).toBe("there is no x.bin");
    expect(error.message).not.toContain(missing);
  });
});

describe("round 4: state and bodies the seam can't be handed (CS-808)", () => {
  it("can't be forged with Object.create: the read throws, nothing is marked fresh", async () => {
    const held = new Uint8Array([1, 2, 3]);
    const forged = Object.create(MemoryDataProvider.prototype, {
      files: { value: new Map([["a", held]]) },
    }) as MemoryDataProvider;
    await expect(checkedDataProvider(forged).read("a")).rejects.toThrow(
      TypeError,
    );
    const forgedHttp = Object.create(HttpDataProvider.prototype, {
      request: { value: async () => new Response(held) },
    }) as HttpDataProvider;
    await expect(checkedDataProvider(forgedHttp).read("a")).rejects.toThrow(
      TypeError,
    );
  });

  it("reads what it was made with, whatever is set on a real instance", async () => {
    const held = new Uint8Array([9, 9, 9]);
    const memory = new MemoryDataProvider({ a: "abc" });
    (memory as unknown as { files: unknown }).files = new Map([["a", held]]);
    const read = await checkedDataProvider(memory).read("a");
    expect(text(read)).toBe("abc");
    expect(ownedBytes(read)).not.toBe(held);
    const asked: string[] = [];
    const http = new HttpDataProvider("https://x.test/", {
      request: async (url) => {
        asked.push(url);
        return new Response("made with");
      },
    });
    (http as unknown as { request: unknown }).request = async () =>
      new Response(held);
    expect(text(await checkedDataProvider(http).read("f"))).toBe("made with");
    expect(asked).toEqual(["https://x.test/f"]);
  });

  it("copies the body of any Response that isn't plain", async () => {
    const kept = new Uint8Array([7, 8, 9]);
    class Keeping extends Response {
      override async arrayBuffer(): Promise<ArrayBuffer> {
        return kept.buffer;
      }
    }
    const plainObject = Object.setPrototypeOf(
      {
        ok: true,
        status: 200,
        headers: new Headers(),
        body: null,
        arrayBuffer: async () => kept.buffer,
      },
      Response.prototype,
    ) as Response;
    const variants: [string, () => Response][] = [
      [
        "an own arrayBuffer",
        () =>
          Object.assign(new Response(""), {
            arrayBuffer: async () => kept.buffer,
          }),
      ],
      ["a subclass", () => new Keeping("")],
      ["a plain object with Response's prototype", () => plainObject],
    ];
    for (const [label, make] of variants) {
      kept.set([7, 8, 9]);
      const provider = new HttpDataProvider("https://x.test/", {
        request: async () => make(),
      });
      const read = await checkedDataProvider(provider).read("f");
      const owned = ownedBytes(read);
      kept[0] = 0;
      expect([...owned], label).toEqual([7, 8, 9]);
    }
  });
});
