# The trust boundary: one way in for values from registered code (design, 2026-11-24)

**What this holds:** the contract of `packages/core/src/boundary/`, the module every seam inlet that takes a value from host-registered code goes through (CS-1188), and the trust model it serves (CS-1187 A). The content-source seam ([content-source-seam.md](content-source-seam.md)) is its first user, and the render feature seam's registrar and stage handle its second (CS-1512); CS-1189 has the other seams adopt it. The module holds no seam's names: each seam brings its own schema table. Each inlet's outcome is an annotation on its schema, in one byte unit, and the table of them below is generated (CS-1049's rule 9, [lifetime-and-boundary.md](lifetime-and-boundary.md), row 5: CS-1512).

**Why it exists.** CS-847's reviews found the content-source boundary trusting what a source handed it, one inlet and one check at a time, so each fix round moved the bug (the step back on CS-847, cause C3). Getters read twice, a forged `Float64Array` allocating without bound, `slice` running a subclass's `Symbol.species`, and messages carrying a pushed value were all the same mistake at different inlets. This module makes the right way the only way: an inlet gets a copy the boundary made, never the caller's value.

## The trust model (CS-1187 A)

**A source is trusted code.** A host registers it, and it runs in the engine's thread with the engine's privileges: it could loop forever or patch a global, and nothing here stops that. Isolating a hostile source is the host's job (a worker, an iframe, a review of what it registers); untrusted plugins are a later exploration, and they would sit behind the same seam.

What the seam guarantees, against careless code rather than hostile code:

- **Snapshot semantics.** What an inlet takes is read once, during the call, into a copy the engine owns. Changing the value afterward changes nothing the engine holds, and the engine never reads it again.
- **Bounded work per call.** Every length and count is read once and checked against a bound before anything is allocated by it. A length the caller forges (a sparse array, a proxy's `length`, an object posing as a typed array) is refused before anything is allocated by it, and every copy of a typed array or buffer is charged against a byte budget per call, so aliasing one buffer can't multiply the bounds. One limit is V8's, not the boundary's: a proxy whose `ownKeys` returns a forged list (`{ length: 1e8 }`) makes V8 build that list before any check can run, about 1 GiB of short-lived memory at 10⁸, and no script can tell a proxy apart to stop it. The refusal follows; the cost is the proxy's maker's, as a loop that never ends would be.
- **Engine-made text.** Every message the boundary makes is fixed text: the inlet's name, a path from the schema and one of a closed list of rules. No value from the caller (a string, a key, a number, a symbol's description, a function's source, a thrown message) appears in an error, a report or a log. The stated exception: a source's own `Error` thrown from its `update`, `open` or `destroy` is relayed as its own words (content-source-seam.md, "What leaves the engine").

Server data reaches a source through `JSON.parse` or structured clone, which can't make getters, proxies or forged typed arrays. So the accepted set is what those two can make: plain data and real typed arrays. Anything else is refused, not interpreted: a `Date`, a `Map`, a `Set`, a `WeakMap`, a `WeakSet`, a `DataView`, a shared buffer, a `RegExp`, an `Error` or a boxed primitive where a record goes is refused by an intrinsic brand check, never copied as `{}`. An object whose prototype isn't `Object.prototype` or null and that no brand claims (a class instance, a `Promise`, which no check can tell without running its code) is read as a record of its own fields.

**Trusted code isn't trusted shaders** ([wgsl-input.md](wgsl-input.md), sections 4.5 and 4.6). That a registered source is trusted code says nothing about the shaders and styles its data carries. In that design, shaders that arrive with content never skip the loop-bound check; only the host's own code can, under `EngineOptions.allowUnboundedLoops`. Whether a host may trust a source's shaders is a later design. One input it starts from is this module's own behavior: an inlet copies what a source pushes into plain data, so no value a source passes on can prove it came from the fetch provider rather than from the source.

## The module

`packages/core/src/boundary/schema.ts` holds the schema language; `packages/core/src/boundary/copyIn.ts` holds the copy and the inlet wrapper. Nothing outside the module reads a caller's value at an inlet.

- `copyIn(schema, value, inlet, root, bytes)` returns a copy of `value` that the engine owns, or throws a `BoundaryRefusal` (a `TypeError`) whose message is `<inlet>: <path> <rule>.` `bytes` is the call's budget.
- `inlet(spec, body, options?)` wraps `body` by an inlet's spec (`InletSpec`: its name, its parameters and its root's outcome). Each argument is copied in by its parameter's schema before `body` runs, every parameter against the one budget of the outcome's `bytes`, so `body` only ever sees copies; it gets them, then the bytes the call was charged. A refusal throws to the caller, or goes to `options.refused` when the outcome turns a refusal into something else (a push becomes an invalidation of everything). Once `options.ended` says its container has ended, a call does what the outcome's `afterEnd` says before any argument is read: it returns nothing (`drop`), or throws `<inlet>: <why>.` Every function an inlet makes is recorded, so a test can tell an inlet from a bare function (`isInlet`).
- `messagesOf(spec)` lists every message an inlet's schemas can produce: the closed set the tests check text against.

### Reading a value once

- **A record:** one `Reflect.ownKeys`, then every key is checked against the schema's fields before any is read: a symbol, or a name the schema doesn't list, is refused. Then one `Reflect.getOwnPropertyDescriptor` per key: an accessor is refused without being called, and so is a non-enumerable field. Only own fields count, so a record's prototype is never read.
- **An array:** `Array.isArray` (true across realms and through a proxy, with no trap), then one descriptor read of `length`, checked against the bound, then one descriptor read per index. A hole, an accessor or an index past the bound is refused. `ownKeys` is never called on an array, since it allocates by the array's length.
- **A typed array:** the intrinsic `%TypedArray%.prototype[Symbol.toStringTag]` getter names its element type, and returns nothing for a proxy or for an object posing as one (`Object.create(Float64Array.prototype)`). Its length is the intrinsic `length` getter's, checked against the bound. The copy is `new Float64Array(n)` (the element type's own constructor, from this realm) filled by the intrinsic `%TypedArray%.prototype.set`. Never `slice`, `map` or `from`: those consult `Symbol.species` and run a subclass's code. A detached array is refused. A subclass, an array from another realm and one over a resizable or shared buffer are accepted and copied as they are at the call. Each is charged its bytes against the call's budget as it is read, and none is allocated until the whole value was read and charged: one buffer handed over twice, or two views over one buffer, is charged twice, and a call past its budget is refused before any copy exists. One whose length or buffer changed between its read and its copy (a trap ran in between) is refused.
- **An `ArrayBuffer`:** the intrinsic `byteLength` getter brands it, and it is copied through two `Uint8Array` views. A detached one is refused.
- **Strings, numbers, booleans and bigints** are immutable: checked, not copied. A string is charged 2 bytes per UTF-16 code unit against the call's byte budget as it is read, and so is a dictionary's key (CS-1512). Functions are code: kept as they are and called later by contract, never read as data. Four other values are kept by reference, each a stated exception to reading once, as a function is, and each refused unless its brand check accepts it:
  - An `AbortSignal`: a platform object the engine reads later (its `aborted`, its events). Its brand is the intrinsic `aborted` getter, which a proxy or a look-alike fails (`ABORT_SIGNAL`, `packages/core/src/boundary/schema.ts`).
  - A decoded model asset at the model sink's `put` (CS-556, `packages/core/src/source/models.ts`): one an engine kind's own decode job made and no put has taken yet. Its brand is membership in a module-private `WeakSet` that `markDecoded` fills from each job's result (`isDecoded`), so no source can build one by hand.
  - A `Credential` in a resolver's result (CS-809's class, `packages/core/src/io/fetchProvider.ts`), designed in [content-profiles.md](content-profiles.md) and built in its round 2 (CS-269; `CREDENTIAL`, `packages/core/src/boundary/schema.ts`). A credential is headers, the origins they go to, and a renew function; it carries no query parameters, since a content URL goes out as given and authority rides in headers (content-profiles.md, "Credentials and requests"). It must stay live: a 401's renewal and `rotate` change its headers in place, and every request reads them when it is made, so a copy would freeze a token that is meant to renew. `instanceof` is no brand, since a forged prototype passes it, so the brand is the decoded asset's kind: `Credential`'s constructor, which has checked its values and origins, adds the instance to a module-private `WeakSet`, and the check is membership in it. It adds only when `new.target === Credential`, so a subclass's instance, whose overrides the constructor never checked, is never branded; and it freezes the instance, its generation and pending renewal kept in module-private state, so no own property can replace a method once the brand is given. An object posing as one (`Object.create(Credential.prototype)`, a record with a `headers` field, or a subclass's instance) is refused, never read as a record.
  - A `FetchProvider` in a resolver's result (`ResolvedAsset.fetch`, CS-1564, the owner's answer CS-1545 A): the provider every request of that content goes through, a worker's included. It must stay live, since its rules, hooks and transport answer each request as it is made. Its brand is membership in `sends`, the module-private `WeakMap` that `FetchProvider`'s constructor fills (`isFetchProvider`, `FETCH_PROVIDER` in `packages/core/src/boundary/schema.ts`). Unlike a credential's, this brand accepts a subclass's instance (the base constructor runs for it too, so "made by its own constructor" holds for it as well), and the instance isn't frozen. That is deliberate: a provider is behavior, not data, and its transport sees every request of its content, that content's credentials included, so a provider is trusted as far as the resolver that returned it, and no further check of its methods would add to that. The brand still refuses a look-alike (`Object.create(FetchProvider.prototype)`, a record with a `fetch` method) and a proxy of a real provider, whose identity isn't the instance's; none is read as a record.
- Every read sits in one `try`: a proxy trap that throws, or a revoked proxy, makes the refusal "can't be read", and the thrown value is dropped.

### The schema table

A schema is plain data, so a seam's table can be read, tested and listed. The kinds:

| Kind | Accepts | Copy | Bound |
| --- | --- | --- | --- |
| `string` | a string, optionally non-empty or one of a list | itself | `max` characters, when given |
| `number` | a number, optionally finite, whole, in `[min, max]` | itself | `[min, max]` |
| `boolean`, `bigint`, `literal` | that primitive (a literal: one value) | itself | a bigint's `[min, max]` |
| `undefined`, `null` | that value | itself | none |
| `function` | a function | the same function | none |
| `brand` | an object a brand check accepts: an `AbortSignal` by its intrinsic getter; a decoded model asset, and (designed) a `Credential`, by a module-private set | the same object | none |
| `array` | an array of `of` | a new array | `max` entries |
| `typedArray` | a real typed array of one of `types` | a new typed array of its type | `max` elements |
| `arrayBuffer` | a real `ArrayBuffer` | a new `ArrayBuffer` | `max` bytes |
| `record` | an object with only the listed fields, required ones present | a new object | its fields |
| `dictionary` | an object whose every own field is `of` | a new object, keys defined as own fields (`__proto__` stays a key) | `max` keys |
| `tagged` | a record whose `tag` field picks one case; `open` gives `UNKNOWN` for a value with no tag it knows (not a record, no tag, a tag no case has) | that case's copy | the case's |
| `oneOf` | the first option whose type matches without a read (`typeof`, `Array.isArray`, a brand) | that option's copy | the option's |
| `plain` | JSON-shaped data: strings, numbers, booleans, null, arrays and records of them | a deep copy | `depth` and, per call, nodes |
| `structured` | `plain` plus typed arrays and `ArrayBuffer`s (a decoder's payload) | a deep copy, buffers copied | the same |

Every call also has a node budget (`MAX_NODES`, 4 194 304 entries): each array entry, record field and dictionary key counts. And it has a byte budget, its inlet's outcome's `bytes`, in one unit: typed arrays and `ArrayBuffer`s their bytes, strings and dictionary keys 2 bytes per UTF-16 code unit, each charged as it is read, aliases each time. A tagged case with an outcome of its own charges against the lesser of its own `bytes` and what the call has left. Per-array bounds alone don't bound a call: 4 096 columns of one 32 MiB array pass each column's bound and add up to 128 GiB (CS-1188's fix round 1), and a key with no `max` let one push of 1 048 576 keys of 200 characters (400 MiB) pass every count (CS-1338 A). Together the two budgets bound a call's work and memory whatever its nesting or aliasing; counts of entries stay as CPU bounds only.

What a schema can't say (that two lengths agree, that offsets increase) the seam checks after the copy, on its own data, with fixed messages of its own.

### Messages

A message is `<inlet>: <path> <rule>.` The path starts at the parameter's name and follows the schema: `.field` for a record's field, `[*]` for an array entry or a dictionary's key, whatever its index or name. So `FeatureSink.put: batch.properties[*] has the wrong type.` and never the column's name. The rules, a closed list:

| Rule | When |
| --- | --- |
| has the wrong type | not the kind the schema takes |
| has a field it doesn't take | a symbol key, a non-enumerable field or a name the schema doesn't list |
| lacks a field it needs | a required field is absent |
| is an accessor, not data | a getter or setter, never called |
| is longer than its bound | a length, count or size past its bound, or past the call's node or byte budget |
| doesn't fit the shared memory budget beside what every source holds | a sink's `put` whose copy is within its own bound but past the room left in the shared memory budget (CS-1784); always at the parameter, never a node under it |
| is out of range | a number or bigint outside its range, not finite or not whole |
| isn't one of the values it takes | a string or literal outside its list, or a tag no case has |
| has a hole | an array index with no field |
| nests deeper than its bound | `plain` or `structured` past its depth |
| can't be read | a read threw: a proxy's trap, a revoked proxy |
| is detached | a typed array or `ArrayBuffer` whose buffer is detached |

`BoundaryRefusal` carries `path` and `rule` as fields, and no `cause`.

## The invariants, tested as classes

Each is tested over generated values, not hand-picked ones (`test/trustBoundary.test.ts`): a seeded generator walks a schema to make values it accepts, then a mutator puts hostile forms at random nodes. The forms: getters (some throwing, some answering differently on a second read), setters, symbol keys, non-enumerable fields, unknown fields, `Symbol.species` subclasses, forged typed arrays (`Object.create(Float64Array.prototype)` with a forged `length`), detached typed arrays, arrays and typed arrays from another realm (`vm`), sparse arrays with forged lengths, proxies with throwing traps, and null-prototype records. Each form is either refused or accepted, and the test knows which.

- **I1, no late reads.** Every object node of the input is wrapped in a proxy whose traps count reads and, once the call has returned, record a late read and throw. The test calls the inlet, revokes every proxy, then runs the engine until its queues are empty (the apply phase, ticks, the budget's arbitration, reads of rows and features). No late read may be recorded; no node's `ownKeys` runs more than once, and no key's descriptor is read more than once. An accepted value deep-equals a model the test took before the call, even after the test changes the original.
- **I2, bounded work.** A forged length or count (a sparse array, a proxy's `length`, an object posing as a typed array, a count no array backs) is refused before any allocation sized by it: the tests check, with the heap's own statistics, that forged lengths of 2³⁰ cost less than 16 MiB together, and that a custom batch of 2²² rows no column backs (32 MiB of feature IDs) is refused before its IDs are allocated. A generated form puts one buffer, and views over one buffer, at the entries of every container of typed arrays in every inlet, past the inlet's byte budget: each is refused, and the batch of 4 096 aliased 32 MiB columns is refused in under a second. These tests measure bytes still held after the calls, not the peak; the peak of a refused call is covered by construction, since no copy is allocated before the whole value is charged.
- **I3, closed text.** Canary values (strings, keys, symbols' descriptions, a function's source, a thrown `Error`'s message, a getter's result) are pushed through every inlet. None appears in any error's message, `cause` or `stack`, any report or any console line, not even as an eight-character piece of one. Every boundary refusal's message is one of `messagesOf`'s.

T1 (test/sourceSeam.test.ts) becomes a heap-growth oracle. It runs rounds of puts, pushes, edits, labels, wants and forged inputs over fresh 64-character keys, each round undone: two to warm up, then one of N steps (1 500) and one of 4N. After full collections it sums the JavaScript data a heap snapshot retains (objects, arrays, strings, closures, numbers, and array buffers) and checks it stays within 128 KiB of its baseline after each. V8's own nodes are left out: its compiled code and system lists grow with what a long round optimizes (a snapshot diff showed them as the only growth, about 100 KiB), and they are no table of the engine's. Retained data, not canaries: it sees a `#` field, a closure or module state, and a string kept in pieces, which review 9 found a canary search misses. Measured clean: 11 to 76 KiB; with a module-level set of the budget's want keys planted, 327 KiB.

## Outcomes as annotations (CS-1049's rule 9, CS-1512)

An inlet's outcome is data on its schema (`Outcome`, `packages/core/src/boundary/schema.ts`), not prose beside it. An inlet's root carries one, and so does each case of each tagged schema, however nested: a push's `kind`, a change set's `op`, an image's pixel `format`, a render feature's pass `slot`. Any other node may carry one; a node with none takes its nearest annotated ancestor's (`outcomesOf`). An outcome says:

- **`bytes`:** the most one call copies in through the node, in one unit: typed arrays and `ArrayBuffer`s their bytes, strings 2 bytes per UTF-16 code unit, charged at copy-in. The root's is the call's budget. Every inlet has one.
- **`refusal`:** what a refusal does: `throw` to the caller; `invalidate`, an invalidation of everything, reported, so the source loads committed state again; or `drop`, reported, with nothing applied.
- **`afterEnd`:** what a call after its container ends does: `throw`, or `drop` without a word; `never` for a value the engine reads while its container lives (a source's capabilities at open, a resolver's result) and asks for no more after it. `inlet` does it, before reading any argument.
- **`apply`:** what applies, and from when, in words. A pushed value keeps the two-outcome rule: it applies to what is resident, or is dropped or invalidated so the source's reload brings it. The one stated loss is a push of samples past the sample buffer.

Budgets are checked against each other by the constants themselves, when `packages/core/src/source/inlets.ts` loads: a source's queue budget (`MAX_QUEUED_BYTES`) is at least its push budget (`MAX_PUSH_BYTES`), and the sample buffer's (`MAX_BUFFERED_SAMPLE_BYTES`) at least a push of samples' (`MAX_SAMPLE_PUSH_BYTES`), so a push the inlet takes always fits an empty queue or buffer. The queue holds at most `MAX_QUEUED_CHANGES` ops and `MAX_QUEUED_BYTES` bytes of a source's changes between apply phases, as the boundary charged them; past either, its whole queue collapses into one invalidation of everything. Samples are counted in bytes, as charged: a push's bytes are held until its last sample applies. Op and node counts stay only as CPU bounds. For the queue and the sample buffer, the bytes held are what the boundary charged, not what a source declares.

**What a put keeps is charged as the engine measures it (CS-1406 A, CS-1784).** What a row sink's or the raster sink's `put` keeps is charged to its source's share of the shared memory budget (`BudgetArbiter`) at the bytes the engine holds, in the same unit: `retainedBytes` (`packages/core/src/source/sinks.ts`) measures each sink's batch or image under a key when it is stored, and for a batch or image just copied in that is what its `put` was charged. A put in place of a key's content replaces its charge. A row sink's `remove`, an invalidation that drops the key and the content's destroy give it back; `release` doesn't, since the engine still holds the rows. A model's upload is charged its measured GPU bytes, as CS-556 measured them; its put ends its key's grant, and its `remove` doesn't, so a key that reloads while its old model is removed keeps its new grant. The rows' feature IDs and the index by ID are the engine's own tables, not charged. The budget keeps each source's charges by sink, then by key, never by a string joining the two: a render feature's ID and a key are any strings, so no separator keeps two of them apart.

A put is refused at the boundary when its copy doesn't fit beside what every source holds. Its outcome says `room`, and its inlet reads the room left in the shared budget (`InletOptions.room`) twice. Before the copy, the call's byte budget is the lesser of its annotation's and the room, so a copy past the room is refused before anything is allocated. After the copy, before the sink holds anything, the room is read again: a copy can run a source's code (a proxy's trap), and that code can put something else, so a put whose copy no longer fits is refused then, with no rows held. Either refusal is `<sink>.put: batch doesn't fit the shared memory budget beside what every source holds.` (`image` for the raster sink), not "is longer than its bound", so the source reads that the shared budget is full, not that its batch passed its own bound. The room counts the key's earlier content, since both are held while the copy is made. A model's upload is measured only once it is made, so one that doesn't fit is taken back and its put refused with the same `BoundaryRefusal`.

The room leaves out the bytes reserved for loads in flight, on purpose: a put is most often such a load landing, and nothing ties a put's key to a want's, so counting reservations would refuse a load against its own. What puts and feed patches hold never pass the budget, and a grant is made only while what is held and reserved fits it. A settle adds the source's own memory, at most its want's reserved bytes, with no check, so what is held can pass the budget by at most the bytes reserved when puts filled it; past the budget, every put and grant is refused until enough is removed.

A feed's change set patches resident rows in place (`ContentRows.applyFeed`). Each batch it writes is charged once, after every op, by the change in the lengths of the strings it wrote, so the inserts and updates of a change set of k ops cost O(k), never a measure of each batch's n rows per op. Each delete still copies its batch without the row and measures it whole. A patch that lengthens a batch by more than the room is not charged: the batch is invalidated, which gives back its charge, and its source reloads it, as it does a batch a patch doesn't fit. A delete in the same change set checks the same room before it puts its batch again, so growth the patches wrote can't pass the room through the delete's whole measure.

`settle` charges only memory the source holds itself, at most its want's bytes: a settle above them is reported and counted at them, and `settle(key)` with no size counts 0 (CS-1887 A). `release` frees that memory but not the rows the source put, and a put over the shared budget throws (CS-1888 A).

### The inlet table

Generated from the annotations by `inletTable` (`packages/core/src/boundary/schema.ts`); `test/inletTable.test.ts` fails when it's stale, and `INLET_TABLE=write npx vitest run test/inletTable.test.ts` writes it. A row marked "inherited" takes its nearest annotated ancestor's outcome.

<!-- inlet table: generated from the annotations (test/inletTable.test.ts); edit the schemas, not this -->

**The content-source seam** (`packages/core/src/source/inlets.ts`):

| Inlet | Node | Bytes | On refusal | After its container ends | Applies |
| --- | --- | --- | --- | --- | --- |
| `SourceHost.changed` | `change` | 256 MiB | invalidate | drop | queued for the next apply phase, in arrival order, samples aside; past its queue's bounds between apply phases (`MAX_QUEUED_CHANGES` ops, or 256 MiB as charged here) its whole queue collapses into one invalidation of everything, reported, and its source loads committed state again; a kind it doesn't know is ignored (CS-831's S5) |
| `SourceHost.changed` | `change`, `kind: invalidate` | 256 MiB | invalidate | drop | in the next apply phase: what its keys or region name (everything, when it names neither) is invalidated, and its source selects and loads it again |
| `SourceHost.changed` | `change`, `kind: features` | 256 MiB | invalidate | drop | in the next apply phase, resolved against what is resident: each op applies to resident rows, or isn't held and the reload brings it (CS-1102 A); a change set that fails its check or its resolve becomes an invalidation of everything, reported |
| `SourceHost.changed` | `change.changes.ops[*]`, `op: insert` | 256 MiB | invalidate | drop | patches the rows of its key in place where they are resident; one for a key nothing resident holds isn't held: its source invalidates the content that holds it, and the reload shows it; a patch its batch can't hold in place (another type or shape, or strings lengthened past the room left in the shared memory budget) invalidates that batch, and the reload brings it |
| `SourceHost.changed` | `change.changes.ops[*]`, `op: update` | 256 MiB | invalidate | drop | patches the rows of its key in place where they are resident; for a key nothing resident holds, nothing is held, and the reload brings it; a patch its batch can't hold in place (another type or shape, or strings lengthened past the room left in the shared memory budget) invalidates that batch, and the reload brings it |
| `SourceHost.changed` | `change.changes.ops[*]`, `op: delete` | 256 MiB | invalidate | drop | removes the resident rows of its key; for a key nothing resident holds, nothing is held |
| `SourceHost.changed` | `change`, `kind: samples` | 16 MiB | invalidate | drop | buffered by time, each applied when its time is due; at most 16 MiB of samples wait, every source together, and a push past that is dropped, reported once per run of drops: the one stated loss, since a reload doesn't bring a sample back and the next one heals a position |
| `FeatureSink.put` | `batch` | 256 MiB | throw | throw | replaces what its key held, from the next tick; the source may reuse what it handed over; what it holds is charged to its source's share of the shared memory budget at its copy's bytes until removed, and a put whose copy doesn't fit beside what every source holds (its key's earlier content included) is refused |
| `PointSink.put` | `batch` | 256 MiB | throw | throw | replaces what its key held, from the next tick; the source may reuse what it handed over; what it holds is charged to its source's share of the shared memory budget at its copy's bytes until removed, and a put whose copy doesn't fit beside what every source holds (its key's earlier content included) is refused |
| `CustomSink.put` | `batch` | 256 MiB | throw | throw | replaces what its key held in the render feature's rows, which the feature reads at its next render; the source may reuse what it handed over; what it holds is charged to its source's share of the shared memory budget at its copy's bytes until removed, and a put whose copy doesn't fit beside what every source holds (its key's earlier content included) is refused |
| `ModelSink.put` | `batch` | 256 MiB | throw | throw | places its decoded asset, kept by reference, under its key from the next tick; an asset is taken by one put only; its upload's measured GPU bytes are charged to its source's share of the shared memory budget until removed, its key's grant ends, and an upload that doesn't fit beside what every source holds is taken back and the put refused |
| `RasterSink.put` | `image` | 256 MiB | throw | throw | replaces what its key held, from the next tick; the source may reuse what it handed over; what it holds is charged to its source's share of the shared memory budget at its copy's bytes until removed, and a put whose copy doesn't fit beside what every source holds (its key's earlier content included) is refused |
| `RasterSink.put` | `image.pixels`, `format: rgba8` | 256 MiB | throw | throw | its pixels as given, 4 bytes a pixel, row by row; their length is checked against its size on the copy |
| `RasterSink.put` | `image.pixels`, `format: encoded` | 256 MiB | throw | throw | its encoded bytes, decoded by the engine before the image shows |
| `RowSink.remove` | `key` | 64 KiB | throw | drop | removes what its key held, from the next tick, and its bytes go back to the shared memory budget; a key it doesn't hold does nothing |
| `ContentSinks.custom` | `feature` | 64 KiB | throw | throw | the row sink of the render feature of that ID (`CustomSink`): its rows are routed to that feature |
| `BudgetClient.want` | `want` | 72 KiB | throw | drop | one of this tick's wants, which the budget's arbitration grants or not at the tick's end; a key loading or held already is ignored |
| `BudgetClient.settle` | `key, bytes` | 64 KiB | throw | drop | its key's slot frees, and the source's own memory for it is held at its bytes from now (0 with no size, CS-1887 A), at most its want's (what the sinks hold is charged as the engine measures it); a size above its want's is reported and counted at its want's bytes, and so is one that isn't a finite number from 0; a key not in flight is reported and ignored |
| `BudgetClient.release` | `key` | 64 KiB | throw | drop | its key's grant, or what its settle held, goes back to the budget at once; what the sinks hold for it stays charged until removed |
| `SourceJobs.submit` | `spec` | 256 MiB | throw | throw | the job runs on the worker pool under its content's request scope, and its apply on the main thread; canceled when its content is destroyed |
| `open` | `capabilities` | 1 MiB | throw | never | read once, when its source opens: the engine reads this copy from then on, and a refusal fails the open |

**A resolver's result** (`packages/core/src/source/resolvers.ts`):

| Inlet | Node | Bytes | On refusal | After its container ends | Applies |
| --- | --- | --- | --- | --- | --- |
| `AssetResolver.resolve` | `asset` | 1 MiB | throw | never | the asset its content opens, read once: its URL copied and checked (absolute, hierarchical, no user information), its credential and its fetch provider kept by reference, each by its brand; a refusal fails the open |

**The render feature seam: the registrar and the stage handle** (`packages/core/src/render/features/inlets.ts`):

| Inlet | Node | Bytes | On refusal | After its container ends | Applies |
| --- | --- | --- | --- | --- | --- |
| `RenderFeaturePassRegistrar.add` | `pass` | 320 KiB | throw | throw | the pass is the view's from this tick, until the feature is asked for its passes again; a refusal leaves the feature no passes in that view |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: opaque` | 320 KiB | throw | throw | its draws are drawn with the surfaces in this view from this tick, writing color, depth and the ID target and casting shadows, until the feature is asked for its passes again |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: translucent` | 320 KiB | throw | throw | its draws are sorted with the blended surfaces in this view from this tick, depth-tested against the opaque ones, until the feature is asked for its passes again |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: ground` | 320 KiB | throw | throw | refused by name: the engine has no pass that draws onto receivers yet (the globe's imagery compositing, CS-555, brings it) |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: overlay` | 320 KiB | throw | throw | refused by name: the engine has no pass that draws over the scene, after tone mapping, yet |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: scene` | 320 KiB | throw | throw | the engine builds a post stage from its options (or keeps the one it built for the same options) and runs it in this view's chain, after the view's own stages of the scene slot, from this tick; `add` returns its handle |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: exposed` | 320 KiB | throw | throw | the engine builds a post stage from its options (or keeps the one it built for the same options) and runs it in this view's chain, after the view's own stages of the exposed slot, from this tick; `add` returns its handle |
| `RenderFeaturePassRegistrar.add` | `pass`, `slot: display` | 320 KiB | throw | throw | the engine builds a post stage from its options (or keeps the one it built for the same options) and runs it in this view's chain, after the view's own stages of the display slot, from this tick; `add` returns its handle |
| `RenderFeatureStageHandle.setUniform` | `name, value` | 4224 bytes | throw | throw | the stage's value in every view it's in, from the next tick |
| `RenderFeatureStageHandle.setEnabled` | `enabled` | 0 bytes | throw | throw | whether the stage runs in every view it's in, from the next tick |

<!-- end of the inlet table -->

## The content-source seam's inlets

Every function a `SourceHost` gives a source is made by `inlet`, with its schema and its outcome in `packages/core/src/source/inlets.ts`; the table above lists them. `attach` copies a source's `capabilities` in once, at open, by the same table: the engine reads its snapshot from then on.

A seam test (test/seams.test.ts) reads `SourceRuntime.host` and names the line of any function it hands a source that isn't an `inlet(...)`; a runtime test walks a real host and checks every function on it with `isInlet`.

**Outside this item, for CS-1189.** `ContentSinks.draws` is the streaming seam's `DrawSink`, and `SourceHost.fetch` is CS-809's `FetchProvider`: both are other seams' inlets, listed in the seam test as its two exceptions, each with its reason.

**What changed for sources with CS-1784.** What a sink's `put` keeps counts against the shared memory budget, and a source's `resident` includes it. A put whose copy doesn't fit beside what every source holds throws a `BoundaryRefusal` (`<sink>.put: batch doesn't fit the shared memory budget beside what every source holds.`), a model's put too. `release` no longer frees what a source's sinks hold: `remove` does. A settle above its want's bytes is counted at them, reported. A source that holds nothing of its own settles at 0; `settle(key)` with no size counts 0 (CS-1887 A: a source that says nothing holds nothing of its own, and what it put is counted once), and one with a size counts that size (at most its want's bytes), on top of what its put is charged. `release` frees the source's own memory but not the rows it put, and a put over the shared budget throws (CS-1888 A, confirmed). A feed's patch that lengthens a batch past the room invalidates that batch.

**What changed for sources with CS-1512.** Every string a source hands over is charged 2 bytes per UTF-16 code unit against the call's budget, so a batch's names and text, a push's keys and a job's payload's strings count with its arrays. A put, a want and a change-set op refuse a key over 32 768 code units, and so does a row name, so a source can't store a key or name it can never remove or patch. A call that takes a key has a budget of 64 KiB, a want 72 KiB, a source's capabilities 1 MiB and a resolver's result 1 MiB. A push of samples has a budget of 16 MiB, and at most 16 MiB of samples wait for their times, every source together, where 100 000 samples did. A push that would take a source's queue past 256 MiB collapses it, as one past `MAX_QUEUED_CHANGES` ops does. A want, `settle` or `release` after its content is destroyed is dropped, a row sink's `remove` too, and `ContentSinks.custom` throws.

**What changed for sources with CS-1188.** A sink copies a batch at `put`, so a source may reuse its arrays afterward; `RowSink.put` no longer holds a batch by reference. A push, a batch, a want or a job spec with a getter, a symbol or a non-enumerable field is refused, where CS-847 read a getter once. A job's payload is copied, its buffers included, so a transfer list moves the engine's copies. A custom batch with rows has a column or names that back its count. An invalidation names at most 10 000 keys (past that, one of everything does the same). `settle` and `release` throw on a key that isn't a string, and `settle` on a size that isn't a number; a size that is a number but not finite and from 0 is still reported and counted at its want's bytes. A push that isn't an object, or has no `kind` it knows, is still ignored.

## CS-847's findings, by invariant

The reviews of CS-847's rounds 1 to 9 (orch-11's `review-CS-847-1.md` to `-9.md` in the store) and the step back. The boundary class (cause C3) is closed by an invariant; the rest were closed in their rounds, outside the boundary, by the fix and test named in that round.

| Finding | Class | Closed by |
| --- | --- | --- |
| 1.5 `settle(NaN)` or a negative size stops loading | a value not checked at an inlet | I2 and the schema: `settle`'s bytes are a finite number from 0, reported and counted at the want's bytes otherwise |
| 1, minor: `want.class in CLASS_RANK` takes `"toString"`; `decodeMs` unchecked | a value not checked at an inlet | the schema: `class` is one of three strings; `decodeMs` a finite number from 0 |
| 1, minor: change-set JSON copies every op before counting; the version echoed | I2, I3 | `changeSetFromJson` counts first (round 2); the push schema bounds `ops` before reading one; no message names a value |
| 1, minor: offsets that don't increase; sample lengths unchecked | a value not checked | the sinks' and admit's checks on the copy |
| 3, minor: `resolve` records keys before it can refuse | late effect of a refused value | round 4's fix; the push is copied whole before anything applies |
| 5, minor: option values' non-finite numbers collide | a value not checked | round 7's options grammar; a push's `plain` copy keeps a number as it is and `checkChangeSet` refuses one JSON can't carry |
| 6, minor: `applySamples` with `__proto__` writes `Object.prototype` | hostile keys | T5, and the boundary's dictionary copy defines every key as an own field |
| 7.4 a malformed invalidation's `keys: "t1"` walked as characters | a value not checked at an inlet | the push schema: `keys` is an array of strings, refused otherwise (I1's generator makes the string form) |
| 7, minor: `messageOf` of a thrown non-`Error`; `where` arguments; `AggregateError` | I3 | I3's canary sweep reads every report, error, cause and stack |
| 8.1 hostile taxonomies (`toString`) read back the inherited function | hostile keys | round 9's maps; T5 reads back every hostile taxonomy |
| 8.5 `admit` re-reads a getter: `ops` three times | I1 | one descriptor read per key; accessors refused without a call; I1's trap counts |
| 8, minor: `fields()` uses `Object.keys`, so symbol and non-enumerable fields pass | I1 | one `Reflect.ownKeys`; symbols and non-enumerable fields refused |
| 8, minor: samples keep resizable buffers by reference | I1 | every typed array is copied with the intrinsic `set` |
| 8, minor: huge ops copied before counted; a long version kept | I2 | the push schema's bounds, checked before reading an entry |
| 8.3, 9.4 T1 misses `#` fields and canaries kept as two-part strings | the oracle | T1 measures retained heap growth, which sees every kind of retention, whatever the string's layout |
| 9.A a forged `Float64Array` (`Object.create(Float64Array.prototype)`, or length 5×10⁷) allocates without bound | I2 | the intrinsic tag and length getters; I2's generator makes both forms |
| CS-1188's fix round 1: one buffer aliased at many entries multiplies the per-array bounds (4 096 columns of one 32 MiB array: 128 GiB) | I2 | a byte budget per call, every copy charged, aliases each time, and nothing allocated until the whole value is charged; the aliasing form at every container of typed arrays |
| 9.B `structuredClone`'s `DataCloneError` prints the value into a report | I3 | no `structuredClone` at an inlet; every refusal is fixed text; I3's canaries in functions and symbols |
| 9, minor: nested symbol or non-enumerable fields dropped silently | I1 | refused at any depth, not dropped |
| 9, minor: sample times not checked finite | a value not checked | admit's check on the copy |
| 9, minor: invalidation keys copied before a count bound | I2 | the push schema bounds `keys` first |
| 9, minor: a source getter's own thrown message reaches reports | I3 | accessors are never called, and a trap's thrown value is dropped |
| Step back: `checkPositions`'s `instanceof` and `.length`; `checkColumns` prints a column's name; `checkChangeSet` prints a field's name; `budget.want` and `settle` print values; `jobs.submit` prints a job type | I1, I2, I3 | each through the boundary; every message fixed |
| 1.1 to 1.4, 1.6 to 1.8; 2.1; 3.1 to 3.3; 4.1, 4.2; 5.1 to 5.3; 6.1 to 6.4; 7.1 to 7.3; 8.2, 8.4 | outside the boundary: decoder types, lifetimes, grants, budget policy, the barrel detector, identity and names, the feed's state, randomness, oracle coverage | their rounds' fixes and tests, listed in content-source-seam.md's "As built" and CS-847's reports |
