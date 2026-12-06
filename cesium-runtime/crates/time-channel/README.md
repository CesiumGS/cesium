# cesium-time-channel: the time side channel, payload format 0.1

The time side channel holds every time-bound value a source carries, availability included, as plain columns, and its evaluator gives each object's values as columns at a scene time, for every viewer (the owner's answer to CS-1788: "all in the side channel"; CS-1804). A reader in the runtime (CZML's, CS-1803; KML's, CS-1802) writes a channel beside its decoded tiles; a viewer asks the runtime to evaluate it each tick and reads the columns. No shader code goes in either payload (CS-1778).

It is two of the runtime's payload formats, sharing one `major.minor` version (CS-1779): the **channel** (`CRTC`) and the **evaluated columns** (`CRTV`). This file is their text; `src/lib.rs` holds their numbers.

## What it carries

- **Objects**: rows `0 .. objects`, in the order the reader assigns (a CZML packet's `id` maps to one). An object may have **availability**: sorted, disjoint intervals. Without it, the object is always available (CZML's rule).
- **Properties**: a name (`position`, `orientation`, `billboard.scale`, …), a kind and a number of components. Each object has a row of **segments** for each property: sorted, disjoint intervals, each holding a constant or samples, in a reference frame. That covers CZML's constant values, its values over intervals, and its sampled values, which may themselves sit inside intervals.
- **Samples**: times, then values with their derivatives (CZML's `cartesianVelocity` gives one), and CZML's options: `interpolationAlgorithm` (`LINEAR`, `LAGRANGE`, `HERMITE`), `interpolationDegree`, and forward and backward `ExtrapolationType` (`NONE`, `HOLD`, `EXTRAPOLATE`) with their durations.

**Time** is TT seconds past J2000, one binary64, as `cesium-frames` and 2.0's `Instant` hold it. The channel never converts between time scales, so it reads no leap-second table: the reader converts a source's UTC (CZML's ISO 8601 dates) to TT when it writes the channel, and the viewer converts its scene time. The leap-second question for times outside the table (CS-1943) doesn't reach the channel; it is the reader's and the viewer's clock's.

## How a value is evaluated

The evaluator follows CesiumJS 1.x's data sources, which are CZML's reference implementation (the pinned 1.147):

- **Availability**: an object is available at `t` when it has no availability, or one of its intervals holds `t`, each end open or closed (2.0's `IntervalSet.contains`; 1.x's `TimeIntervalCollection.contains`). NaN is in no interval.
- **Segments**: a property's value comes from the segment that holds `t` (1.x's `CompositeProperty` and `TimeIntervalCollectionProperty`); none holds it: no value.
- **Samples** (1.x's `SampledProperty.getValue`):
  - At a sample's own time: that sample's value.
  - Before the first sample: none with `NONE` or when `first − t` is past a nonzero duration; the first sample's value with `HOLD`; the window at the start, carried back, with `EXTRAPOLATE`. After the last, the same forward. A duration of 0 means no limit.
  - Otherwise a window of samples: `LINEAR` takes 2; `LAGRANGE` `max(degree + 1, 2)`; `HERMITE` `max(floor((degree + 1) / (derivatives + 1)), 2)`; each at most the samples there are. It starts `floor((n − 1) / 2) + 1` samples before the first sample after `t` (`n` the window's size), moved to fit inside the samples. One sample and a time not its own: no value.
  - The arithmetic is 1.x's, operation for operation (`src/interpolate.rs`), in times relative to the window's last sample. A unit quaternion is interpolated as a rotation vector relative to the window's last sample and applied to it, as 1.x's `Quaternion` does.
- **Three differences from 1.x, deliberate** (each a 1.x bug; the record holds a case of each, and 2.0's test checks that 1.x still differs there):
  - 1.x's `HERMITE` without derivatives drops terms for every component when any one component's divided differences of some order are all zero, for instance a position whose z stays 0. Here each component keeps its interpolating polynomial.
  - 1.x's `HERMITE` with derivatives gives (0, 0, 0) between samples when every divided difference past order 0 is zero, for instance a stationary position with zero velocity: it counts orders from -1, no term at all. Here the order-0 term always counts, so it gives the position.
  - 1.x's forward `HOLD` reads the wrong place when the samples carry derivatives. Here it gives the last sample's value.
- **Inertial positions** (CZML's `INERTIAL`) are refused by name, row by row, until CS-1828 converts them.

## The record

`vectors/time-channel.txt` holds cases of samples and of intervals, the times asked, and what the evaluator answered through the whole path (built, packed, read back, evaluated): 16 sampled cases over every algorithm, extrapolation, derivatives, quaternions, one-sample edges and a stationary value, and availability and values over intervals with open, closed, touching and infinite ends. `tests/time_channel_vectors.rs` writes it from fixed inputs (`CESIUM_RUNTIME_WRITE_FIXTURES=1`) and fails when it isn't what the build writes. 2.0's `test/runtimeTimeChannelRecord.test.ts` (no Rust needed) checks it:

- **Intervals** against 2.0's own evaluator for them, `@cesium/time`'s `IntervalSet`: bit for bit.
- **Samples** against 1.x's `SampledProperty`: the same status at every time, and the same value bit for bit on plain components; a unit quaternion within 2⁻⁵⁰ per component, since its arccosine, sine and cosine come from the math crate here and from JavaScript's `Math` in 1.x (measured on 2026-12-05: 3 of 476 components differ, by at most 1.7 × 10⁻¹⁷).

2.0's `test/runtimeTimeChannel.test.ts` runs the WebAssembly job on a channel written in TypeScript from this file and checks its columns against the same record, bit for bit.

The record is a sample: agreement there is agreement at those inputs, not a property of every input. Neither side's accuracy is stated by it.

## Precision

A time is one binary64 of TT seconds past J2000. From about 2017-01-05 to 2034-01-10 (2²⁹ to 2³⁰ s past J2000) the spacing of those numbers is 2⁻²³ s, about 119 ns, so writing a time rounds it by at most about 60 ns; an object moving at 7.5 km/s moves 0.45 mm in that time. That is the rounding of the stored time. A value's accuracy is its samples' and its interpolation's, which the channel can't tell: the samples' accuracy is the source's.

## The channel (`CRTC`)

One buffer: a header, eight tables. Every place in it is an offset from its first byte. All numbers are little-endian. Its length is a multiple of 8, and every table starts on a multiple of 8 from the buffer's first byte: the tables are aligned in memory only when the buffer is. The runtime reads every number by its bytes, so it needs no alignment; a host that reads a table in place as typed values (a C struct array, a JavaScript `Float64Array`) puts the buffer on a multiple of 8 first.

A writer never lets two tables overlap. A reader doesn't check that: it reads each table by its own descriptor, and every check below still holds for what it reads. A reader ignores every reserved field, which a writer sets to 0. A table may hold entries nothing references, which a reader ignores: rows past the last property's, intervals, segments, sampled records or numbers no one points to.

### Header (120 bytes in 0.1)

| Offset | Type                | Field                                                     |
| ------ | ------------------- | --------------------------------------------------------- |
| 0      | u32                 | Magic, `CRTC` (0x43545243)                                |
| 4      | u16                 | Major version (0)                                         |
| 6      | u16                 | Minor version (1)                                         |
| 8      | u32                 | Header bytes (120 in 0.1)                                 |
| 12     | u32                 | Total bytes                                               |
| 16     | u32                 | Objects                                                   |
| 20     | u32                 | Reserved, 0                                               |
| 24     | 8 × (u32, u32, u32) | Each table's offset, count and stride, in the order below |

### Tables

`NONE` is 0xFFFFFFFF. A record's stride is in its table's descriptor, so a newer minor version can add fields at the end of a record and an older reader still reads the fields it knows.

| Table         | Stride in 0.1      | Fields                                                                                                                                                                                                                                                                                |
| ------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0, strings    | 1 (count is bytes) | UTF-8 bytes each name points into, as (offset, length) from this table's start                                                                                                                                                                                                        |
| 1, objects    | 8                  | u32 first interval of the object's availability (`NONE`: always available), u32 count (0 with an interval: never available). Its count is the header's objects                                                                                                                        |
| 2, intervals  | 24                 | f64 start, f64 stop (TT seconds past J2000; ±infinity allowed, NaN refused), u32 flags (bit 0: start closed; bit 1: stop closed), u32 reserved                                                                                                                                        |
| 3, properties | 24                 | u32 name (offset, length), u32 kind (1 plain, 2 unit quaternion), u32 components (1 to 16; 4 for a quaternion), u32 first row (the property has one row per object, from here: property `p`'s rows start at `p × objects`), u32 reserved                                              |
| 4, rows       | 8                  | u32 first segment (`NONE`: no value at any time), u32 count                                                                                                                                                                                                                           |
| 5, segments   | 16                 | u32 interval, u32 reference frame (0 none, 1 Earth-fixed, 2 inertial), u32 form (1 constant, 2 sampled), u32 data (a constant: its first number; sampled: its record in table 6)                                                                                                      |
| 6, sampled    | 48                 | u32 first time (a number), u32 samples, u32 first value (a number), u32 derivatives (0 to 2), u32 algorithm (1 linear, 2 Lagrange, 3 Hermite), u32 degree (0 to 32), u32 backward type, u32 forward type (0 none, 1 hold, 2 extrapolate), f64 backward duration, f64 forward duration |
| 7, numbers    | 8                  | f64: times, values, constants                                                                                                                                                                                                                                                         |

A sample's values are its value's components, then each derivative's: `components × (1 + derivatives)` numbers per sample, sample after sample. A constant is `components` numbers. Values, derivatives and constants aren't checked to be finite: a NaN or an infinity in them reaches the evaluated columns as the arithmetic carries it. Times, interval ends and durations are checked.

### What the reader checks

`ChannelView::new` checks a channel before anything reads it, and refuses it naming the rule. The checks take time linear in the channel's size; an evaluate's time is bounded by the work limit below, not by the size. The rules: the magic and the major version; the header's size and the total; every table inside the payload, aligned, with a stride at least this version's, and a count under its limit; every reference inside its table; every name's UTF-8, and the names' lengths together no more than the strings table's bytes; every interval not NaN and not empty; each object's availability and each row's segments sorted and disjoint (two intervals may share an end when only one holds it); each property's rows at its index times the objects, and the rows' segment counts together no more than the segments, so no reference pattern multiplies the work; each sampled segment's times finite and strictly increasing, its options known, its durations finite and not negative, and all sampled segments' samples together no more than the channel's numbers; each segment's values inside the numbers for its property's components; a quaternion with four components and no derivatives; and one evaluate's work under its limit (`MAX_EVALUATE_WORK`, below). `ChannelBuilder` packs a channel and reads it back through the same checks, and also refuses values that don't match their property's components.

## The evaluated columns (`CRTV`)

One buffer, returned by a job and copied out once. Little-endian; every column of values starts on a multiple of 8 from the buffer's first byte, so it is aligned in memory only when the buffer is: a JavaScript `ArrayBuffer` is, and a native host that reads the columns in place (the C interface, later) puts the buffer on a multiple of 8 first.

### Header (56 bytes in 0.1)

| Offset | Type | Field                                            |
| ------ | ---- | ------------------------------------------------ |
| 0      | u32  | Magic, `CRTV` (0x56545243)                       |
| 4      | u16  | Major version (0)                                |
| 6      | u16  | Minor version (1)                                |
| 8      | u32  | Header bytes (56 in 0.1)                         |
| 12     | u32  | Total bytes                                      |
| 16     | f64  | The time evaluated, TT seconds past J2000        |
| 24     | u32  | Objects                                          |
| 28     | u32  | Properties                                       |
| 32     | u32  | Availability's offset: one u8 per object, 1 or 0 |
| 36     | u32  | The property records' offset                     |
| 40     | u32  | The property records' stride (24 in 0.1)         |
| 44     | u32  | The names' offset (UTF-8)                        |
| 48     | u32  | The names' bytes                                 |
| 52     | u32  | Reserved, 0                                      |

### A property record (24 bytes in 0.1)

u32 name (offset from the names, length), u32 kind, u32 components, u32 values' offset (f64, `objects × components`, object after object; NaN in a row without a value), u32 status's offset (u8 per object).

### Status

| Byte | Name              | Meaning                                                                   |
| ---- | ----------------- | ------------------------------------------------------------------------- |
| 0    | `value`           | The row has a value                                                       |
| 1    | `no-interval`     | No segment of the property holds the time                                 |
| 2    | `before-samples`  | Before the first sample, with no backward extrapolation or past its limit |
| 3    | `after-samples`   | After the last sample, with no forward extrapolation or past its limit    |
| 4    | `too-few-samples` | One sample, and the time isn't its own                                    |
| 5    | `inertial`        | The values are in an inertial reference frame, refused until CS-1828      |
| 6    | `time-not-finite` | The time is NaN, or infinite where samples are asked                      |

A newer minor version may add a status. A reader takes a status byte it doesn't know as a row without a value, whose values are NaN. A newer minor version may also add a kind, but a reader refuses evaluated columns with a property of a kind it doesn't know (`EvaluatedView::new`, and `readTimeValues` in the WebAssembly module's `cesium_runtime_jobs.js`), since it can't tell what the values mean: a host pins one runtime release, so its reader and the runtime that wrote the columns agree.

## Limits

| Limit               | Value   | What it bounds                                            |
| ------------------- | ------- | --------------------------------------------------------- |
| `MAX_CHANNEL_BYTES` | 512 MiB | One channel                                               |
| `MAX_RESULT_BYTES`  | 512 MiB | The evaluated columns, checked before they are allocated  |
| `MAX_OBJECTS`       | 2^24    | Objects, so an object's index survives a viewer's float32 |
| `MAX_PROPERTIES`    | 2^12    | Properties                                                |
| `MAX_TABLE_ENTRIES` | 2^26    | Intervals, rows, segments or sampled records              |
| `MAX_SAMPLES`       | 2^24    | Samples in one sampled segment                            |
| `MAX_COMPONENTS`    | 16      | Components of one value                                   |
| `MAX_DERIVATIVES`   | 2       | Derivatives per sample                                    |
| `MAX_DEGREE`        | 32      | An interpolation degree; a window of at most 33 samples   |
| `MAX_NAME_BYTES`    | 32,768  | A property's name, as the trust boundary's limit on a key |
| `MAX_EVALUATE_WORK` | 2^27    | One evaluate's work, in work units                        |

### The work limit

A channel's size doesn't bound an evaluate's time. Rows may share one sampled record, so each 24 bytes of a row and its segment can ask for a full degree-32 window: a crafted channel of 2^20 such rows (32 MiB, HERMITE degree 32, 16 components) took 12 s for one evaluate natively. So `ChannelView::new` also counts one evaluate's work at its worst time and refuses a channel past `MAX_EVALUATE_WORK`, by name. `ChannelView::work` gives the count.

The work is in units of about a nanosecond of the evaluator, natively: each object's availability (its interval search), and each row's search for its segment and its values written, plus its costliest segment's window (the samples read, a quaternion's conversions, and the algorithm's loops; `src/evaluate.rs`, `sampled_work`). It is counted, not timed, so the same channel passes or fails everywhere. Memoizing a window within one call was the other choice, and it wasn't taken: it bounds only rows that share a record. A writer can give every row a window of its own for about 340 bytes a row (a sampled record whose values start one number further along, and the 33 numbers the samples rule asks for), and 512 MiB of those is about 1.6 million degree-32 windows, about 30 s at the rate above. A count bounds both.

The limit, 2^27 units, is set so ordinary channels pass with room: 10,000 objects, each with availability, a position (HERMITE degree 5 with velocities), an orientation (LAGRANGE degree 7) and eight constants, count 9,760,000 units, 7.3% of it (`tests/channel.rs`). Measured natively on 2026-12-05 (an Apple M2, release build at opt-level 3, the machine busy with other work), with every row on one shared 33-sample record and as many rows as the limit allows, one evaluate took:

| Rows' shape                                  | Units per row | Rows      | Evaluate | ns per unit |
| -------------------------------------------- | ------------- | --------- | -------- | ----------- |
| Constant, 16 components                      | 49            | 2,739,137 | 117 ms   | 0.87        |
| `LINEAR`, 16 components                      | 105           | 1,278,264 | 137 ms   | 1.02        |
| `LAGRANGE` degree 7, 3 components            | 149           | 900,790   | 170 ms   | 1.27        |
| `LAGRANGE` degree 32, 1 component            | 1,213         | 110,649   | 189 ms   | 1.41        |
| `LAGRANGE` degree 32, 16 components          | 2,233         | 60,106    | 152 ms   | 1.13        |
| `HERMITE` degree 5, 3 components, velocities | 226           | 593,883   | 170 ms   | 1.27        |
| `HERMITE` degree 32, 1 component             | 1,344         | 99,864    | 155 ms   | 1.15        |
| `HERMITE` degree 32, 16 components           | 18,699        | 7,177     | 146 ms   | 1.09        |
| `HERMITE` degree 32, 16 components, 2 deriv. | 18,677        | 7,186     | 150 ms   | 1.12        |
| Unit quaternion, `LINEAR`                    | 188           | 713,924   | 144 ms   | 1.07        |
| Unit quaternion, `LAGRANGE` degree 32        | 3,016         | 44,501    | 144 ms   | 1.07        |
| Unit quaternion, `HERMITE` degree 32         | 5,325         | 25,205    | 146 ms   | 1.09        |

The worst case under the limit was 189 ms; one row more is refused in each. The crafted channel above is refused in about 12 ms, before any evaluate. The WebAssembly module is slower than native code, and a loaded machine slower still; the count is the bound, and these times are what it bought on one machine.

## Versions

A minor version only adds: fields at the end of a record or of a header (each states its size), a table, a kind, a frame, a form, an algorithm, a status. A reader refuses another major version by name, and reads a newer minor version's records by their stated stride (`tests/channel.rs` reads a channel rewritten with longer records). Until 1.0, a host pins one exact runtime release.

## Not here yet

- **Inertial positions**: CS-1828 converts them, with IAU 2006/2000A and Earth orientation in `cesium-frames`.
- **The C interface**: the WebAssembly module has the job type (`cesium-runtime:time-evaluate`); the C interface gets it with the C build item, as the source jobs do.
- **A run of times in one call**, for a path's lead and trail: a later minor version, when a viewer draws paths.
- **CZML's other interpolated types**: those with their own interpolation in 1.x beyond the unit quaternion (none of CZML's graphics properties need another today).
