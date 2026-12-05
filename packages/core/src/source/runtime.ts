/**
 * The engine's side of the content-source seam (CS-847): kinds and
 * resolvers, `open`, one `SourceHost` per source, the tick that updates
 * every placed source and then arbitrates the budget, and pushes applied in
 * the apply phase.
 *
 * - **Open:** a reference goes through the resolvers (the host's, then
 *   plain URLs), the registry picks the kind, its decoders load into every
 *   worker, and the kind opens the source over its host.
 * - **Tick:** each source whose content an item shows gets `update` with
 *   its views, its clock (its world's scene time, and wall time apart:
 *   CS-960 A), its grant and the invalidations since; then the arbiter
 *   grants this tick's wants (`BudgetArbiter`).
 * - **Push:** `host.changed` queues the change and wakes the engine; it
 *   applies in the apply phase (`Jobs.slice`), under the phase's budget: what
 *   doesn't fit waits for the next tick's phase. Samples carry their times:
 *   in real time they apply as they arrive; on a stepped clock (CS-816) they
 *   wait until their world's scene time reaches them, so a replayed feed
 *   gives the same rows.
 *   The engine never polls a source (CS-863: a source may poll its own server).
 * - **Names and labels** (CS-1101 A, CS-1149 A): a content's name is
 *   declared, in a grammar no URL satisfies, or a session name the engine
 *   mints at `open` from 16 random bytes, with nothing from the kind, the
 *   URL or the options in it; a session name is reported once at `open`.
 *   The engine's own text names a content by a label it mints, its kind and
 *   an ordinal (`labelOf`), never by its name, a content key or a row key.
 * - **One way in** (`admit`): a push is checked once, at `host.changed`,
 *   and becomes a checked change of a type only `admit` makes; a known kind
 *   malformed in any way becomes an invalidation of everything, reported;
 *   a kind it doesn't know is ignored. The queue holds checked changes
 *   only, and the apply phase takes nothing else.
 * - **Two outcomes** (CS-1102 A): a pushed change is applied to what is
 *   resident, or turned into an invalidation; the engine keeps nothing else
 *   of it. An op for a key nothing resident holds, a peer's insert included,
 *   is not held: the source invalidates the content that holds an insert,
 *   and its reload shows it. A change set that fails its check, or its
 *   resolve against its content, becomes an invalidation of everything,
 *   reported.
 * - **Bounds:** between ticks a source may queue at most `MAX_QUEUED_CHANGES`
 *   ops (a change set counts its ops, an invalidation its keys), a CPU
 *   bound, and `MAX_QUEUED_BYTES` bytes, as the boundary charged its pushes
 *   (CS-1512). Past either, its whole queue, change sets included,
 *   collapses into one invalidation of everything, reported: its source
 *   loads committed state again, which is at or past what it pushed
 *   (CS-1085 A), so nothing is lost; what it pushes until that applies is
 *   covered by it. At most `MAX_BUFFERED_SAMPLE_BYTES` bytes of samples
 *   wait for their times; a push past that is dropped, reported once per
 *   run of drops. That is a stated loss: a reload doesn't bring a sample
 *   back, and the next one heals a position.
 * - **Outcomes as data:** every inlet's refusal, after-end and apply rule
 *   is its annotation (`inlets.ts`), and the inlet does what it says.
 * - **Held bytes, measured** (CS-1406 A, CS-1784): what a sink's `put`
 *   keeps is charged to its source's share of the shared budget at the
 *   bytes the engine holds (`ContentRows.meter`; a model's upload at its
 *   measured GPU bytes), until it is removed or invalidated. A put whose
 *   copy doesn't fit beside what every source holds is refused at the
 *   boundary, as a put past its own bound is. `settle` charges only what
 *   the source holds itself, at most its want's bytes, and 0 with no
 *   size (CS-1887 A). `release` frees that, not the rows it put (CS-1888 A).
 * - **Close:** destroying content cancels its source's jobs. After that its
 *   sinks' `put`, `ContentSinks.custom` and `jobs.submit` throw; a row
 *   sink's `remove`, the budget's `want`, `settle` and `release`, and its
 *   pushes are dropped.
 */
import type { FetchProvider } from "../io/fetchProvider.ts";
import { RequestScope, scopedFetch } from "../io/requestPath.ts";
import type { TextureTranscodePath } from "../profile/paths.ts";
import { ContentName } from "../scene/identity.ts";
import type { Job, Jobs, JobSpec } from "../io/Jobs.ts";
import { inlet } from "../boundary/copyIn.ts";
import type { InletSpec } from "../boundary/schema.ts";
import {
  admitCopy,
  admitRefused,
  invalidation,
  type Admitted,
  type CheckedFeatures,
  type CheckedInvalidation,
  type CheckedSamples,
} from "./admit.ts";
import { BudgetArbiter, type BudgetOptions } from "./budget.ts";
import { SourceContent } from "./content.ts";
import {
  INLETS,
  MAX_BUFFERED_SAMPLE_BYTES,
  MAX_QUEUED_BYTES,
} from "./inlets.ts";
import {
  ContentModels,
  markDecoded,
  refusingModels,
  type ModelPlacer,
} from "./models.ts";
import type { ChangeOp } from "./editing.ts";
import {
  SourceKinds,
  UrlResolver,
  moduleHref,
  type KindRef,
  type ModuleLoader,
} from "./registry.ts";
import type {
  AssetRef,
  AssetResolver,
  AuthFailure,
  ResolvedAsset,
  BudgetClient,
  ContentKey,
  ContentSinks,
  ContentSource,
  SourceClock,
  SourceHost,
  SourceJobs,
  RowSink,
  SourceJobSpec,
  SourceView,
  Want,
} from "./types.ts";

/**
 * Most ops one source may queue between apply phases: a change set counts
 * its ops, an invalidation its keys, any other change one (CS-1102 A).
 */
export const MAX_QUEUED_CHANGES = 10_000;

/** The worker pool, as the runtime uses it (`WorkerPool`). */
export interface DecoderPool {
  readonly jobs: Pick<Jobs, "slice">;
  submit<R, A = R>(spec: JobSpec<R, A>): Job<A>;
  loadDecoder(jobType: string, url: string | URL): void;
}

/**
 * What the runtime needs of its engine.
 * @internal
 */
export interface SourceRuntimeOptions {
  readonly pool: DecoderPool;
  /** Wakes the engine's loop. */
  readonly wake?: () => void;
  /**
   * Rows a render feature reads at its next render changed (CS-848): bumps
   * the engine's "rows" revision, so its views draw again. Default: `wake`.
   */
  readonly rowsChanged?: () => void;
  /** The provider every request goes through (default: `FetchProvider.default`, read when asked). */
  readonly fetch: () => FetchProvider;
  /**
   * The clock `content`'s source sees: its world's scene time, and the
   * engine's wall time apart; or a test's fake (until CS-816's stepped clock).
   */
  readonly clock: (content: SourceContent) => SourceClock;
  /** The views that show `content`. */
  readonly views?: (content: SourceContent) => readonly SourceView[];
  readonly budget?: BudgetOptions;
  /** How a kind's module is imported (default: `import()`). */
  readonly load?: ModuleLoader;
  /**
   * How the model sink uploads and places a glTF asset (CS-556,
   * scene/contentModels.ts). Absent, `ContentSinks.models` refuses a put.
   */
  readonly models?: ModelPlacer;
  /**
   * What KTX2 and Basis textures transcode to (`SourceHost.textureTarget`):
   * the engine's device's path. Default "rgba8", which every device samples.
   */
  readonly textureTarget?: () => TextureTranscodePath;
  /** Where a source's failure or a dropped change is reported. */
  readonly report?: (message: string) => void;
  /**
   * Whether a world's item holds `key`: a content ID taken from its name
   * skips it, as a second item of a tileset takes an ordinal.
   */
  readonly itemKeyTaken?: (key: string) => boolean;
  /**
   * Fills `bytes` with random bytes, for the session names minted at
   * `open` (CS-1149 A). Default `crypto.getRandomValues`; a test seeds it.
   */
  readonly random?: (bytes: Uint8Array<ArrayBuffer>) => void;
}

/**
 * What `Engine.open` takes besides the reference.
 * @experimental
 */
export interface OpenOptions {
  /**
   * The content's name, its dataset's (CS-1087 A): what its feature IDs
   * are projected from and its change sets name it by. It wins over its
   * resolver's (`ResolvedAsset.name`). 1 to 128 characters from ASCII
   * letters, digits and `. _ ~ : + -`, its parts joined with `:`, as in
   * `ion:96188:v3` (CS-1150 A): no `/` and no `@`, so `open` refuses a URL,
   * an authority with a path, or a path of several parts. Default: the resolver's, else a session name the engine mints
   * (CS-1149 A), so its feature IDs last for this session only, reported
   * at `open`. Only a declared name gives the same feature IDs across
   * opens, worlds, runs and peers.
   */
  readonly name?: string;
  /**
   * The content's ID: its first item's key, for its instance IDs, and
   * nothing more. Default: its name.
   */
  readonly id?: string;
  readonly signal?: AbortSignal;
  /**
   * Resolvers asked first for this open, before the engine's and plain
   * URLs: a content profile's (`ContentProfile.resolvers`). They are not
   * added to the engine, so another open never sees them, and a shared
   * engine serves Viewers with different profiles.
   * @experimental
   */
  readonly resolvers?: readonly AssetResolver[];
}

interface Opened {
  readonly content: SourceContent;
  readonly client: BudgetClient;
  /**
   * Its request scope (CS-1626): its asset's root and credential, and its
   * resolver's hook. Released when it closes.
   */
  readonly scope: RequestScope;
  /** Its source's jobs not yet settled: canceled when it closes. */
  readonly jobs: Set<Job<unknown>>;
  /**
   * Its model sink, for an engine kind's source (CS-556): what it holds is
   * freed when it closes. Undefined for any other kind's.
   */
  models: ContentModels | undefined;
  /** Its kind is the engine's own (`SourceKinds.isEngineKind`). */
  readonly engineKind: boolean;
  /** The ops of its changes in the queue now (`MAX_QUEUED_CHANGES`). */
  queued: number;
  /** The bytes of its changes in the queue now, as charged (`MAX_QUEUED_BYTES`). */
  queuedBytes: number;
  /**
   * Its queue collapsed into one invalidation of everything that hasn't
   * applied yet: what it pushes until then is covered by it.
   */
  collapsed: boolean;
}

/** A checked change waiting for the apply phase: samples wait apart. */
interface Queued {
  readonly opened: Opened;
  readonly change: CheckedInvalidation | CheckedFeatures;
  /** Its ops, as counted against `MAX_QUEUED_CHANGES`. */
  readonly ops: number;
  /** Its bytes, as the boundary charged them (`MAX_QUEUED_BYTES`). */
  readonly bytes: number;
  /** The invalidation of everything an overflow collapsed its queue into. */
  readonly collapse?: true;
}

interface BufferedSample {
  readonly opened: Opened;
  readonly samples: CheckedSamples["samples"];
  readonly index: number;
  readonly time: number;
  readonly seq: number;
  /** Its push's bytes, held until the last of its samples applies. */
  readonly push: BufferedPush;
}

/** A push of samples in the buffer: its bytes as charged, and how many of its samples still wait. */
interface BufferedPush {
  readonly bytes: number;
  left: number;
}

/**
 * Kinds, resolvers and every open source of one engine (`Engine.sources`).
 * @experimental
 */
export class SourceRuntime {
  readonly kinds: SourceKinds;
  readonly budget: BudgetArbiter;
  private readonly resolvers: AssetResolver[] = [];
  private readonly url = new UrlResolver();
  private readonly opened: Opened[] = [];
  /** Contents opened so far, by kind: the ordinals labels take. */
  private readonly ordinals = new Map<string, number>();
  /**
   * Changes waiting for the apply phase, in arrival order (samples aside),
   * from `queueHead` on: applied ones are skipped, not shifted out.
   */
  private queue: Queued[] = [];
  private queueHead = 0;
  /**
   * Samples waiting for their times, from `samplesHead` on, in time order
   * (then arrival) once `samplesSorted`: the due ones are a prefix, so a
   * tick reads one sample to know whether any is due.
   */
  private samples: BufferedSample[] = [];
  private samplesHead = 0;
  private samplesSorted = true;
  /** Bytes of the samples waiting, as charged (`MAX_BUFFERED_SAMPLE_BYTES`). */
  private sampleBytes = 0;
  /** A push of samples was dropped at the bound; cleared by one that fits. */
  private samplesDropping = false;
  private seq = 0;
  private applyScheduled = false;
  private destroyed = false;

  /** Fills a session name's 16 bytes (`SourceRuntimeOptions.random`). */
  private readonly random: (bytes: Uint8Array<ArrayBuffer>) => void;

  /** @internal The engine's own modules make one here: the constructor is private. */
  static make(options: SourceRuntimeOptions): SourceRuntime {
    return new SourceRuntime(options);
  }

  /** Use `Engine.sources`. */
  private constructor(private readonly options: SourceRuntimeOptions) {
    this.random =
      options.random ??
      ((bytes) => void globalThis.crypto.getRandomValues(bytes));
    this.kinds = new SourceKinds(options.load);
    this.budget = new BudgetArbiter(options.budget, (message) =>
      this.reportMessage(message),
    );
  }

  /**
   * Registers a kind by module reference (`{ id, module: new URL(…, import.meta.url) }`).
   * @experimental
   */
  registerKind(ref: KindRef): void {
    this.kinds.register(ref);
  }

  /**
   * Adds a resolver, asked before those added earlier and before plain URLs.
   * @experimental
   */
  addResolver(resolver: AssetResolver): void {
    if (this.resolvers.some((r) => r.id === resolver.id)) {
      throw new Error(
        `addResolver: a resolver "${resolver.id}" is added already.`,
      );
    }
    this.resolvers.unshift(resolver);
  }

  /**
   * @internal Whether an open content's item key is `key` in `world`: its
   * content ID, while it is open and in that world or in none yet. A tileset
   * item's derived key there skips it.
   */
  reservesItemKey(key: string, world: unknown): boolean {
    return this.opened.some(
      ({ content }) =>
        content.id === key &&
        (content.world === undefined || content.world === world),
    );
  }

  /** Every open content, in the order opened. */
  get contents(): readonly SourceContent[] {
    return this.opened.map((o) => o.content);
  }

  /**
   * Where `ref` lives, without opening it: the first resolver that accepts
   * it, from `options.resolvers`, then the engine's (`addResolver`, the
   * last added first), then plain URLs. `open` resolves the same way; the
   * Viewer resolves a tileset's or terrain's reference with it until those
   * load through the seam (CS-554, CS-555).
   * @experimental
   */
  resolve(
    ref: AssetRef,
    options: Pick<OpenOptions, "resolvers" | "signal"> = {},
  ): Promise<ResolvedAsset> {
    const resolver = this.resolverFor(ref, options);
    if (!resolver) {
      return Promise.reject(
        new Error("open: no resolver accepts the reference."),
      );
    }
    return resolver.resolve(ref, this.resolveInit(options));
  }

  /** The resolver `resolve` and `open` use for `ref`, if any accepts it. */
  private resolverFor(
    ref: AssetRef,
    options: Pick<OpenOptions, "resolvers">,
  ): AssetResolver | undefined {
    return (
      options.resolvers?.find((r) => r.accepts(ref)) ??
      this.resolvers.find((r) => r.accepts(ref)) ??
      (this.url.accepts(ref) ? this.url : undefined)
    );
  }

  /** What a resolver is given: the engine's provider, and the caller's signal. */
  private resolveInit(options: Pick<OpenOptions, "signal">): {
    readonly fetch: FetchProvider;
    readonly signal?: AbortSignal;
  } {
    return {
      fetch: this.options.fetch(),
      ...(options.signal ? { signal: options.signal } : {}),
    };
  }

  /**
   * Resolves `ref`, picks its kind, opens the source and returns its
   * content, for `World.add` to place.
   * @experimental
   */
  async open(ref: AssetRef, options: OpenOptions = {}): Promise<SourceContent> {
    // The resolver `resolve` would use: its hook goes in the content's
    // request scope (CS-1626).
    const resolver = this.resolverFor(ref, options);
    if (!resolver) {
      throw new Error("open: no resolver accepts the reference.");
    }
    const asset = await resolver.resolve(ref, this.resolveInit(options));
    options.signal?.throwIfAborted();
    const kind = await this.kinds.pick(asset);
    options.signal?.throwIfAborted();
    if (this.destroyed) {
      throw new Error("open: the engine is destroyed.");
    }
    const types = new Set<string>();
    for (const decoder of kind.decoders ?? []) {
      this.options.pool.loadDecoder(decoder.type, moduleHref(decoder.module));
      types.add(decoder.type);
    }
    const declared = options.name !== undefined ? options.name : asset.name;
    const name =
      declared === undefined ? this.sessionName() : declaredName(declared);
    const ordinal = (this.ordinals.get(kind.id) ?? 0) + 1;
    this.ordinals.set(kind.id, ordinal);
    const label = labelOf(kind.id, ordinal);
    const content = SourceContent.make(
      this.contentId(options.id, name.text, label),
      asset,
      kind.id,
      name,
      label,
    );
    // A put or a remove in any of its row sinks is engine state an on-demand
    // engine draws: render features read the rows at the next render (CS-848).
    content.rows.onChange = () =>
      (this.options.rowsChanged ?? this.options.wake)?.();
    if (!name.declared) {
      this.reportMessage(
        `open: ${label} has no declared name (OpenOptions.name, ResolvedAsset.name): its feature IDs last for this session only; declare a name to keep them.`,
      );
    }
    const client = this.budget.client(label);
    const opened: Opened = {
      content,
      client,
      scope: new RequestScope({
        root: asset.url,
        headers: asset.credentials?.headers,
        // The asset's own provider (CS-1545 A), else the engine's, read per request.
        provider: asset.fetch ?? this.options.fetch,
        // The URL resolver has no hook: a plain URL's refusal stands.
        ...("onAuthFailure" in resolver && resolver.onAuthFailure
          ? {
              onAuthFailure: (
                failure: AuthFailure,
                init: { readonly signal: AbortSignal },
              ) => resolver.onAuthFailure!(failure, init),
            }
          : {}),
      }),
      jobs: new Set(),
      models: undefined,
      engineKind: this.kinds.isEngineKind(kind.id),
      queued: 0,
      queuedBytes: 0,
      collapsed: false,
    };
    // What its sinks hold is charged to it as the engine measures it, until
    // it is removed (CS-1406 A, CS-1784): never a number its source gives.
    // A feed's patch that lengthens what a batch holds must fit the room.
    content.rows.meter = (sink, key, bytes) =>
      this.budget.measure(client, sink, key, bytes);
    content.rows.room = () => this.budget.room;
    if (opened.engineKind) {
      // The engine charges what a model's upload measures, not the source.
      opened.models = new ContentModels(content, this.options.models, {
        room: () => this.budget.room,
        hold: (key, bytes) => this.budget.measure(client, "models", key, bytes),
        land: (key) => this.budget.land(client, key),
      });
    }
    content.onDestroy = () => this.close(opened);
    let source: ContentSource | undefined;
    try {
      source = kind.open(asset, this.host(opened, types));
      content.attach(source);
    } catch (error) {
      // Closed as any content is: jobs it submitted are canceled, its sinks
      // close and its budget client goes.
      try {
        content.destroy();
      } catch (destroyError) {
        this.report(`${label}'s destroy`, destroyError);
      }
      try {
        source?.destroy(); // opened, then refused (`attach`): the content never held it
      } catch (destroyError) {
        this.report(`${label}'s source's destroy`, destroyError);
      }
      throw error;
    }
    this.opened.push(opened);
    this.options.wake?.();
    return content;
  }

  /** A session name (CS-1149 A): 16 random bytes, nothing else. */
  private sessionName(): ContentName {
    const bytes = new Uint8Array(16);
    this.random(bytes);
    return ContentName.session(bytes);
  }

  /**
   * One tick: updates every placed source, then grants this tick's wants.
   * Returns true while grants were made (their sources act next tick).
   * @internal The engine's loop calls it.
   */
  tick(): boolean {
    if (this.destroyed) {
      return false;
    }
    for (const opened of this.opened) {
      const { content } = opened;
      if (!content.shown) {
        continue;
      }
      const grant = this.budget.takeGrant(opened.client);
      const invalidated = content.takeInvalidated();
      try {
        content.contentSource.update({
          views: this.options.views?.(content) ?? [],
          clock: this.options.clock(content),
          grant,
          invalidated,
        });
      } catch (error) {
        // What it was granted and didn't settle goes back: in flight, its
        // wants would be ignored and its origin's slots held for good. So do
        // its invalidations: its next update sees them again.
        this.budget.returnGrant(opened.client, grant.keys);
        content.restoreInvalidated(invalidated);
        this.report(`${content.label}'s update`, error);
      }
    }
    const granted = this.budget.arbitrate();
    if (this.hasDueSample()) {
      this.scheduleApply();
    }
    return granted > 0;
  }

  /** How many samples wait for their times. */
  get bufferedSamples(): number {
    return this.samples.length - this.samplesHead;
  }

  /** How many bytes of samples wait for their times, as the boundary charged them. */
  get bufferedSampleBytes(): number {
    return this.sampleBytes;
  }

  /**
   * Closes every source. One whose `destroy` throws is reported, and the
   * others close all the same.
   */
  destroy(): void {
    this.destroyed = true;
    for (const opened of [...this.opened]) {
      try {
        opened.content.destroy();
      } catch (error) {
        this.report(`${opened.content.label}'s destroy`, error);
      }
    }
    this.queue = [];
    this.queueHead = 0;
    this.samples = [];
    this.samplesHead = 0;
    this.sampleBytes = 0;
  }

  /**
   * What `opened`'s source gets. Every function on it is an inlet
   * (`../boundary/`, CS-1188): each argument is copied in by its schema
   * (`inlets.ts`) before the engine reads it, so the engine never reads a
   * source's value but through the boundary, and once its content is
   * destroyed each does what its annotation's `afterEnd` says (CS-1512). `sinks.models` is one too, for
   * an engine kind's source (`INLETS.modelsPut`); any other kind's refuses
   * every put (`refusingModels`, CS-556). Two exceptions, other seams' own
   * (CS-1189): `sinks.draws`, the streaming seam's `DrawSink`, and `fetch`,
   * CS-809's `FetchProvider`. `textureTarget` is a value the engine gives,
   * and takes nothing.
   */
  private host(opened: Opened, types: ReadonlySet<string>): SourceHost {
    const { pool, clock, textureTarget } = this.options;
    const label = opened.content.label;
    // Its container: the content, and the runtime that opened it.
    const ended = {
      ended: () =>
        opened.content.destroyed || this.destroyed
          ? "the content is destroyed"
          : undefined,
    };
    const jobs: SourceJobs = {
      submit: inlet(
        INLETS.submit,
        <R, A>(spec: SourceJobSpec<R, A>): Job<A> => {
          if (!types.has(spec.type)) {
            throw new Error(
              `SourceJobs.submit: a job's type isn't one of ${label}'s kind's decoders.`,
            );
          }
          // On the boundary's copy of the spec: an engine kind's results are
          // marked before its source sees them, so the model sink takes only
          // an asset its own decoder made (CS-556).
          const apply = spec.apply;
          const marked: JobSpec<R, A> = opened.engineKind
            ? {
                ...(spec as JobSpec<R, A>),
                apply: (result: R) => {
                  markDecoded(result);
                  return apply ? apply(result) : (result as unknown as A);
                },
              }
            : (spec as JobSpec<R, A>);
          // The content's resource goes with its job and stays on the page
          // (WorkerPool): the worker's requests are sent under its scope.
          const job = pool.submit<R, A>({
            ...marked,
            payload: { ...marked.payload, resource: opened.scope.resource },
          });
          opened.jobs.add(job);
          job.promise.finally(() => opened.jobs.delete(job)).catch(() => {}); // the source's own promise reports its failure
          return job;
        },
        ended,
      ) as SourceJobs["submit"],
    };
    const client = opened.client;
    const budget: BudgetClient = {
      want: inlet(INLETS.want, (want: Want) => client.want(want), ended),
      settle: inlet(
        INLETS.settle,
        (key: ContentKey, bytes: number | undefined) => {
          client.settle(key, bytes);
          this.options.wake?.(); // a slot freed: waiting wants may go
        },
        ended,
      ),
      release: inlet(
        INLETS.release,
        (key: ContentKey) => client.release(key),
        ended,
      ),
      get resident() {
        return client.resident;
      },
    };
    const rows = opened.content.rows.sinks();
    // A put copies at most what the shared budget has room for, beside what
    // every source holds, its key's earlier content included (CS-1784).
    const put = { ...ended, room: () => this.budget.room };
    const sinks: ContentSinks = {
      draws: opened.content.drawSink,
      // The model sink is an inlet for an engine kind's source; any other
      // kind's refuses every put (CS-556). Its batch is a key and a
      // matrix: its upload's bytes are checked once measured (`ContentModels`).
      models: opened.models
        ? rowSinkInlets(INLETS.modelsPut, opened.models, ended)
        : refusingModels,
      images: rowSinkInlets(INLETS.imagesPut, rows.images, put),
      features: rowSinkInlets(INLETS.featuresPut, rows.features, put),
      points: rowSinkInlets(INLETS.pointsPut, rows.points, put),
      custom: inlet(
        INLETS.custom,
        (feature: string) =>
          rowSinkInlets(INLETS.customPut, rows.custom(feature), put),
        ended,
      ),
    };
    const scoped = scopedFetch(opened.scope, "content");
    return {
      fetch: scoped,
      jobs,
      budget,
      sinks,
      get clock() {
        return clock(opened.content);
      },
      get textureTarget() {
        return textureTarget?.() ?? "rgba8";
      },
      changed: inlet(
        INLETS.changed,
        (change: Parameters<typeof admitCopy>[0], charged: number) =>
          this.push(opened, admitCopy(change), charged),
        {
          ...ended,
          // Its annotation: a refusal is an invalidation of everything.
          refused: (refusal) => this.push(opened, admitRefused(refusal), 0),
        },
      ),
    };
  }

  /**
   * A source's push, admitted (`admit`), then queued for the apply phase,
   * and the engine wakes. A kind it doesn't know is ignored; a known kind
   * malformed in any way becomes an invalidation of everything, reported.
   */
  private push(
    opened: Opened,
    admitted: Admitted | undefined,
    bytes: number,
  ): void {
    if (this.destroyed || opened.content.destroyed) {
      return;
    }
    if (!opened.content.capabilities.pushes) {
      this.report(
        `${opened.content.label}'s push`,
        new Error("it declares pushes: false; dropped."),
      );
      return;
    }
    if (admitted === undefined) {
      return; // a kind it doesn't know: the union is open (CS-831's S5)
    }
    const { change, ops, refused, what } = admitted;
    if (refused) {
      this.reportMessage(
        `${opened.content.label}'s ${what ?? "push"} is refused, and becomes an invalidation of everything, so its source loads committed state again: ${messageOf(refused)}`,
      );
    }
    if (change.kind === "samples") {
      if (!this.bufferSamples(opened, change, bytes)) {
        return;
      }
    } else if (opened.collapsed) {
      return; // the invalidation of everything it queued covers it
    } else if (opened.queued + ops > MAX_QUEUED_CHANGES) {
      this.collapse(opened, "ops");
    } else if (opened.queuedBytes + bytes > MAX_QUEUED_BYTES) {
      this.collapse(opened, "bytes");
    } else {
      this.queue.push({ opened, change, ops, bytes });
      opened.queued += ops;
      opened.queuedBytes += bytes;
    }
    this.scheduleApply();
    this.options.wake?.();
  }

  /**
   * A push past `MAX_QUEUED_CHANGES` or `MAX_QUEUED_BYTES` (`over` says
   * which): its whole queue, change sets included, collapses into one
   * invalidation of everything, reported. Its source then loads committed
   * state, at or past every change it pushed, so nothing is lost (CS-1102 A).
   */
  private collapse(opened: Opened, over: "ops" | "bytes"): void {
    this.queue = this.queue
      .slice(this.queueHead)
      .filter((q) => q.opened !== opened);
    this.queueHead = 0;
    this.queue.push({
      opened,
      change: invalidation(),
      ops: 1,
      bytes: 0,
      collapse: true,
    });
    opened.queued = 1;
    opened.queuedBytes = 0;
    opened.collapsed = true;
    this.report(
      `${opened.content.label}'s push`,
      new Error(
        `more than ${over === "ops" ? MAX_QUEUED_CHANGES : MAX_QUEUED_BYTES} ${over} queued between ticks: its queue, change sets included, collapses into one invalidation of everything, and its source loads committed state again.`,
      ),
    );
  }

  /**
   * Buffers checked samples (`admit`: their arrays agree in length) for
   * the apply phase, `bytes` the push's charge at the boundary. Drops the
   * push when it would pass `MAX_BUFFERED_SAMPLE_BYTES`, and each sample
   * whose time isn't finite; reports each (a run of pushes dropped at the
   * bound, once). Returns whether any sample was buffered.
   */
  private bufferSamples(
    opened: Opened,
    change: CheckedSamples,
    bytes: number,
  ): boolean {
    const where = `${opened.content.label}'s samples`;
    const { samples } = change;
    const count = samples.times.length;
    if (this.sampleBytes + bytes > MAX_BUFFERED_SAMPLE_BYTES) {
      if (!this.samplesDropping) {
        this.samplesDropping = true;
        this.report(
          where,
          new Error(
            `more than ${MAX_BUFFERED_SAMPLE_BYTES} bytes of samples would wait for their times; dropped, and so is each push after it until one fits.`,
          ),
        );
      }
      return false;
    }
    // Its bytes are held until its last sample applies: they hold its arrays.
    const push: BufferedPush = { bytes, left: 0 };
    this.samplesDropping = false;
    let dropped = 0;
    for (let i = 0; i < count; i++) {
      const time = samples.times[i]!;
      if (!Number.isFinite(time)) {
        dropped++;
        continue;
      }
      const last = this.samples[this.samples.length - 1];
      if (last && this.samples.length > this.samplesHead && time < last.time) {
        this.samplesSorted = false; // sorted when next read
      }
      this.samples.push({
        opened,
        samples,
        index: i,
        time,
        seq: this.seq++,
        push,
      });
      push.left++;
    }
    if (push.left > 0) {
      this.sampleBytes += bytes;
    }
    if (dropped > 0) {
      this.report(
        where,
        new Error(`${dropped} of ${count} have no finite time; those dropped.`),
      );
    }
    return dropped < count;
  }

  private scheduleApply(): void {
    if (this.applyScheduled) {
      return;
    }
    this.applyScheduled = true;
    this.options.pool.jobs.slice({
      type: "source-changes",
      step: (budgetMs) => {
        const done = this.applyDue(budgetMs);
        if (done) {
          this.applyScheduled = false;
        } else {
          this.options.wake?.(); // the rest goes in the next tick's phase
        }
        return { done };
      },
    });
  }

  /**
   * The apply phase's step: queued changes in order, then due samples by
   * time, until about `budgetMs` is spent (at least one goes). Returns
   * whether everything due applied.
   */
  private applyDue(budgetMs: number): boolean {
    const start = performance.now();
    const spent = () =>
      budgetMs !== Infinity && performance.now() - start >= budgetMs;
    if (this.queueHead < this.queue.length) {
      // Its source selects again in the next tick (`SourceTick.invalidated`).
      this.options.wake?.();
    }
    let applied = 0;
    while (this.queueHead < this.queue.length) {
      if (applied > 0 && spent()) {
        this.compactQueue();
        return false;
      }
      const queued = this.queue[this.queueHead]!;
      const { opened, change } = queued;
      this.queue[this.queueHead++] = undefined!; // let it go
      opened.queued -= queued.ops;
      opened.queuedBytes -= queued.bytes;
      if (queued.collapse) {
        opened.collapsed = false;
      }
      applied++;
      if (opened.content.destroyed) {
        continue;
      }
      try {
        switch (change.kind) {
          case "invalidate":
            this.invalidate(opened, change);
            break;
          case "features":
            this.applyFeatures(opened, change);
            break;
        }
      } catch (error) {
        this.report(`${opened.content.label}'s ${change.kind} change`, error);
      }
    }
    this.queue = [];
    this.queueHead = 0;
    let finished = true;
    // Due samples are a prefix once sorted: applied by time, then arrival.
    while (this.hasDueSample()) {
      if (applied > 0 && spent()) {
        finished = false;
        break;
      }
      const s = this.samples[this.samplesHead]!;
      this.samples[this.samplesHead++] = undefined!; // let it go
      if (--s.push.left === 0) {
        this.sampleBytes -= s.push.bytes;
      }
      applied++;
      if (s.opened.content.destroyed) {
        continue;
      }
      try {
        s.opened.content.rows.applySamples(s.samples, s.index, s.index + 1);
      } catch (error) {
        // One sample's failure doesn't lose the others.
        this.report(`${s.opened.content.label}'s sample`, error);
      }
    }
    this.compactSamples();
    return finished;
  }

  /**
   * Whether a buffered sample is due: in real time any; on a stepped clock,
   * one its content's scene time reached. Samples wait in one time order,
   * so on stepped clocks of different worlds the earliest waits for its own
   * world's (CS-816 steps them).
   */
  private hasDueSample(): boolean {
    if (this.samplesHead >= this.samples.length) {
      return false;
    }
    if (!this.samplesSorted) {
      this.samples = this.samples
        .slice(this.samplesHead)
        .sort((a, b) => a.time - b.time || a.seq - b.seq);
      this.samplesHead = 0;
      this.samplesSorted = true;
    }
    const head = this.samples[this.samplesHead]!;
    const clock = this.options.clock(head.opened.content);
    return !clock.stepped || head.time <= clock.seconds;
  }

  /** Drops the applied part of the queue once it is most of it. */
  private compactQueue(): void {
    if (this.queueHead > 1024 && this.queueHead * 2 > this.queue.length) {
      this.queue = this.queue.slice(this.queueHead);
      this.queueHead = 0;
    }
  }

  /** Drops the applied samples once they are most of the buffer. */
  private compactSamples(): void {
    if (this.samplesHead === this.samples.length) {
      this.samples = [];
      this.samplesHead = 0;
    } else if (
      this.samplesHead > 1024 &&
      this.samplesHead * 2 > this.samples.length
    ) {
      this.samples = this.samples.slice(this.samplesHead);
      this.samplesHead = 0;
    }
  }

  /** A checked invalidation: its keys go, and its source selects again. */
  private invalidate(opened: Opened, change: CheckedInvalidation): void {
    const rows = opened.content.rows;
    // Keys named go; with neither keys nor a region, everything does. A
    // region alone is the source's to map to keys (`SourceTick.invalidated`).
    const keys =
      change.keys ?? (change.region === undefined ? [...rows.keys()] : []);
    rows.drop(keys);
    for (const key of keys) {
      opened.client.release(key);
    }
    opened.content.noteInvalidated(change);
  }

  /**
   * Others' committed change set from the source's feed (CS-1085 A,
   * CS-1102 A), checked by `admit`: resolved by its keys, then applied to
   * what is resident, under this client's edits (`ContentRows.applyFeed`).
   * An op for a key nothing resident holds is not held: the source's next
   * load brings committed state. Batches a patch doesn't fit are
   * invalidated, so the source loads them again. A change set that fails
   * its resolve (an ID that isn't its key's) becomes an invalidation of
   * everything, reported: its good ops are lost no more than a reload
   * loses them.
   */
  private applyFeatures(opened: Opened, change: CheckedFeatures): void {
    const { content } = opened;
    let ops: ChangeOp[];
    try {
      // Its own source's feed: no `source` check, since it can only be its own.
      ops = content.resolveOps(change.changes.ops);
    } catch (error) {
      this.reportMessage(
        `${content.label}'s change set is refused, and becomes an invalidation of everything, so its source loads committed state again: ${messageOf(error)}`,
      );
      this.invalidate(opened, invalidation());
      return;
    }
    const stale = content.rows.applyFeed(ops);
    if (stale.length > 0) {
      this.invalidate(opened, invalidation(stale));
    }
  }

  private close(opened: Opened): void {
    const at = this.opened.indexOf(opened);
    if (at >= 0) {
      this.opened.splice(at, 1);
    }
    // Its pending hook calls and requests stop.
    opened.scope.release();
    // Its jobs stop: none applies into a destroyed content.
    for (const job of [...opened.jobs]) {
      job.cancel();
    }
    opened.jobs.clear();
    this.budget.remove(opened.client);
    this.queue = this.queue
      .slice(this.queueHead)
      .filter((q) => q.opened !== opened);
    this.queueHead = 0;
    this.samples = this.samples
      .slice(this.samplesHead)
      .filter((s) => s.opened !== opened);
    this.samplesHead = 0;
    // Its models' draws went with its items; their uploads go now.
    try {
      opened.models?.close();
    } catch (error) {
      this.report(`${opened.content.label}'s models`, error);
    }
  }

  /**
   * Content `explicit`'s ID, or `named` (its name's text) when none is
   * given. Two open contents never share one, since it is their first
   * items' key, and so in their instance IDs (feature IDs never depend on
   * it): a second `explicit` is refused, and a second `named` takes an
   * ordinal (`#2`), reported, as a second item of a tileset does. A session
   * name is never a second, so only a declared name meets that rule. A
   * `named` one also skips the keys worlds' items hold: content and tileset
   * items take one ordinal rule.
   */
  private contentId(
    explicit: string | undefined,
    named: string,
    label: string,
  ): string {
    const taken = new Set(this.opened.map((o) => o.content.id));
    if (explicit !== undefined) {
      if (typeof explicit !== "string" || explicit.length === 0) {
        throw new TypeError("open: an id is a non-empty string.");
      }
      if (taken.has(explicit)) {
        throw new Error(
          "open: an open content has this id already: each content's id is its own.",
        );
      }
      return explicit;
    }
    let ordinal = 1;
    const idOf = (n: number) => (n === 1 ? named : `${named}#${n}`);
    const held = (id: string) =>
      taken.has(id) || (this.options.itemKeyTaken?.(id) ?? false);
    while (held(idOf(ordinal))) {
      ordinal++;
    }
    if (ordinal > 1) {
      this.reportMessage(
        `open: ${label}'s name is open or drawn already; without an id its content ID, and its items' instance IDs, take the ordinal #${ordinal}, which depends on the order it was opened (its feature IDs don't). Give each content an id (OpenOptions.id).`,
      );
    }
    return idOf(ordinal);
  }

  private report(where: string, error: unknown): void {
    this.reportMessage(`${where} threw: ${messageOf(error)}`);
  }

  private reportMessage(message: string): void {
    if (this.options.report) {
      this.options.report(message);
    } else {
      console.error(message);
    }
  }
}

/**
 * A row sink behind the boundary: `put` copies its batch in by `put`'s
 * schema, within `options.room` when it has one, and `remove` its key,
 * before `sink` reads either.
 */
function rowSinkInlets<B>(
  put: InletSpec,
  sink: RowSink<B>,
  options: {
    readonly ended: () => string | undefined;
    readonly room?: () => number;
  },
): RowSink<B> {
  const ended = { ended: options.ended };
  return Object.freeze({
    put: inlet(put, (batch: B) => sink.put(batch), options),
    remove: inlet(INLETS.remove, (key: string) => sink.remove(key), ended),
  });
}

/**
 * A declared name (`OpenOptions.name`, `ResolvedAsset.name`), refused at
 * `open` outside the grammar no URL satisfies (CS-1101 A).
 */
function declaredName(declared: unknown): ContentName {
  try {
    return ContentName.declared(declared);
  } catch (error) {
    throw new TypeError(`open: ${messageOf(error)}`, { cause: error });
  }
}

/**
 * What the engine's own text names content by (CS-1101 A): its kind and an
 * ordinal, minted at `open`. The one function that builds it.
 */
function labelOf(kind: string, ordinal: number): string {
  return `"${kind}" content ${ordinal}`;
}

/**
 * What `error` says: an `Error`'s message, the source's own words. Of
 * anything else thrown, only that it isn't an `Error`: the value may be its
 * URL.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "a value that isn't an Error";
}
