# Accuracy statements named by the GUM and the VIM, and mapped to positional accuracy measures

**What this holds:** The note CS-1945 asks for. It says what each level of `Confidence` (`"1σ" | "95%" | "max"`, `packages/frames/src/frameAccuracy.ts`) means in the terms of JCGM 100 (the GUM) and JCGM 200 (the VIM). It maps the engine's accuracy statements onto the named positional accuracy measures (CE90, LE90 and their 95% forms), and proposes names for CS-102's review. **It renames nothing.** Written 2026-12-05.

**Not decided here.** Any public name, any default, any numeric meaning of an existing field. Each is a question for the owner in section 6, with options and a recommendation. Adding readers for CE90 and LE90 is CS-245's work, not this note's.

## 1. What was read

Each source below was read on 2026-12-05 and is recorded, with what was read, in `handbook/src/sources.ts` (`jcgm100`, `jcgm200`, `nssda`, `iso19157`).

- **JCGM 100:2008 (GUM).** Read from the PDF's text: 2.3.1 to 2.3.6, 3.1.7, 4.3.7, E.1, G.2.2 with Table G.1, and G.6.6.
- **JCGM 200:2012 (VIM).** Read from the PDF's text: 2.13, 2.15, 2.26, 2.30, 2.35 to 2.38.
- **FGDC-STD-007.3-1998, the National Standard for Spatial Data Accuracy (NSSDA).** Read, chapter 3.
- **ISO 19157 (data quality) was not read.** It is sold, and ISO's catalogue pages refused an automated fetch. So this note makes no claim about which measure names ISO 19157 gives, or their numbers. Where the mapping in section 3 says "ISO 19157's element or measure", it means the kind of statement the standard's data quality scope covers, and the names stay unconfirmed until someone reads the standard (section 6, question 5). The NSSDA is what was read, and it is the source for every factor below.
- **Not read:** JCGM 102:2011 (Supplement 2 to the GUM, any number of output quantities), which is the GUM's own extension to vector results, and the GUM's 2026 amendment.

## 2. What each level of `Confidence` means

### What the GUM and the VIM give us to say it with

- **Standard uncertainty** (GUM 2.3.1, VIM 2.30): uncertainty expressed as a standard deviation. **Combined** (GUM 2.3.4): the square root of a sum of variance and covariance terms.
- **Expanded uncertainty** (GUM 2.3.5, VIM 2.35): the combined standard uncertainty times a **coverage factor** k (GUM 2.3.6, VIM 2.38). It defines an interval with a **coverage probability** (VIM 2.37). GUM 2.3.5 note 2 says a specific level needs an assumption about the distribution, and the level is known only as far as the assumption is justified.
- **A bound** with nothing known inside it is a uniform (rectangular) distribution with variance a²/3, a being the half-width (GUM 4.3.7, equations 6 and 7). The probability of lying inside is "for all practical purposes" one.
- **One number or several.** The GUM treats the measurand as a scalar (3.1.7). A vector result is its covariance matrix, in the GUM's examples only. A 3D position error is such a vector. A single "meters" figure for a position is therefore a choice of summary, and the summary has to be named.
- **Do not call a coverage interval a confidence interval** (VIM 2.36 note 2); coverage probability is the term, "level of confidence" being the GUM's older wording (VIM 2.37 note 2). This is a reason to rename the `Confidence` type (section 6).

### What a figure's `meters` is: a 3D RMS, not a per-axis standard uncertainty

The code reads a position figure `meters` as a covariance of `meters² / 3` in every axis (`pointAccuracy.ts`). Its total, `PointAccuracy.meters`, is the square root of the covariance's trace. So `meters` at level `"1σ"` is:

`meters = √(σx² + σy² + σz²)`, the root-mean-square 3D error,

and for an isotropic error each axis has `σ = meters / √3`. It is not the standard uncertainty of any one quantity, and not a radius that holds a stated share of the errors: for an isotropic normal error, 60.8% of errors are no larger than it. The label "1σ" is right for each axis's `σ` and for a `radians` figure. It is loose for `meters`. This is the one finding in this note that changes how a reader should read the numbers; it changes none of them.

### The three levels, per quantity

<!-- prettier-ignore -->
| Level | Quantity | In GUM and VIM terms | Region and axes | Conversion the code makes to 1σ |
| --- | --- | --- | --- | --- |
| `"1σ"` (default) | `meters` (position) | The root of the sum of the per-axis variances: a summary of a combined standard uncertainty (covariance), k = 1 per axis. Not a GUM output. | 3D (spherical) RMS. Per axis: `meters / √3` if isotropic. | none |
| `"1σ"` | `radians` | Standard uncertainty (GUM 2.3.1) of one angle about one axis. | One axis (1D). | none |
| `"95%"` with `"normal"` | `meters` | Expanded uncertainty, coverage probability 0.95. The 3D radius holding 95% of an isotropic normal: k = 2.7955 per axis (χ² with 3 degrees of freedom). | Radial, 3D: a ball of radius `meters`. In units of the root-trace figure, k = 1.6140. | `× √3 / 2.7955` (0.6196) |
| `"95%"` with `"normal"` | `radians` | Expanded uncertainty, coverage probability 0.95, k = 1.95996 (GUM G.2.2 and Table G.1 give 1.960). | One axis, two-sided. | `× 1 / 1.95996` |
| `"max"` with `"uniform"` | `meters` | A bound: the half-width a of a distribution assumed uniform in a ball. Coverage probability 1 by assumption. This extends GUM 4.3.7 from 1D to 3D. | Radial, 3D. A uniform ball has `E[r²] = 3a²/5`, so RMS = a√(3/5) and each axis is a/√5. | `× √(3/5)` (0.7746) |
| `"max"` with `"uniform"` | `radians` | A bound: GUM 4.3.7 exactly, u = a/√3 (k = √3 reaches the bound). | One axis. | `× 1 / √3` |

Three remarks.

- **`"max"` is a Type B input, not an output.** GUM 4.3.7 covers a bound as information about an input, turned into a standard uncertainty by assuming a uniform distribution. It does not cover combining bounds into a worst case by linear addition, which is what a geometry `bound` does (`GeometryAccuracy`, a pick's pixel footprint, a snap's tolerance). GUM E.1 argues against "safe" or "conservative" uncertainty that errs large on purpose. So a `bound` is a statement of our own, and it stays one under its own name. It is never read as a standard uncertainty without the distribution that makes it one, as the owner's answer 4 (2026-11-10, in `geometry-through-placement-review.md`) already says.
- **`PointAccuracy.confidence: "95%"` is a bounding sphere.** The total at `"95%"` is 2.7955 times the longest semi-axis of the 1σ error ellipsoid. The 95% ellipsoid has semi-axes of 2.7955 times each; the sphere of the longest holds at least 95%. It is a coverage region (VIM 2.36 speaks of intervals; the extension to regions is JCGM 102, not read) that over-covers when the errors differ by axis. When a route's rotation can't be taken (`reliable` is false, `packages/frames/src/pointAccuracy.ts:341` and `659-668`), the code multiplies the RMS sum by 2.7955, a per-axis factor. That over-states an isotropic 95% radius by √3 compared with the ellipsoid path. A follow-up will fix it.
- **A figure with no stated distribution has no coverage.** A `"95%"` or `"max"` figure with no `distribution` is refused when composed, naming the edge. That matches GUM 2.3.5 note 2.

## 3. The engine's accuracy statements, mapped to named measures

### Conversions from a root-trace figure

For an isotropic normal 3D error with `meters` m (the root-trace figure), `σ = meters / √3` per axis. The NSSDA's factors for the error of one axis, or of two independent equal axes, then give:

<!-- prettier-ignore -->
| Measure | Factor on σ | Source | Times `meters` |
| --- | --- | --- | --- |
| Circular error at 90% (CE90, 2D) | 2.146 | NSSDA, its comparison with the NMAS (CMAS) | 1.2390 |
| Circular error at 95% (CE95, 2D) | 2.4477 (= 1.7308 × RMSE_r) | NSSDA, `Accuracy_r` | 1.4132 |
| Linear error at 90% (LE90, 1D) | 1.6449 | NSSDA (vertical at the 90% level) | 0.9497 |
| Linear error at 95% (LE95, 1D) | 1.9600 | NSSDA, `Accuracy_z` | 1.1316 |
| 3D radius holding 95% (this engine's `"95%"`) | 2.7955 | χ² with 3 degrees of freedom | 1.6140 |
| Horizontal RMS (2D RMS) | √2 | NSSDA, RMSE_r = √2 × RMSE_x | 0.8165 |

These need three things the engine can supply but a bare `meters` cannot:

1. **A local up.** CE is for the horizontal plane and LE for the vertical, so the covariance has to be in a local-level reference frame (east, north, up), at a point on a named datum. The covariance in `pointAccuracy` is in the result reference frame's own axes. Where that reference frame is an engineering or local-level one, the split is direct.
2. **Equal, independent horizontal errors.** The NSSDA's factors assume `RMSE_x = RMSE_y`. With unequal horizontal axes there is no single factor; a circle of the larger axis's σ times the factor over-covers, and says so.
3. **A normal error.** The factors hold only for one. A figure that comes from a bound, a prediction or an estimate (`estimated`, `predicted` in `AccuracyFigure`) does not become a CE90 by arithmetic; the reader is told what it was.

### Which statement maps to what

<!-- prettier-ignore -->
| Engine statement | What it is in GUM and VIM terms | Positional accuracy measure it fits |
| --- | --- | --- |
| `FrameAccuracy.meters` / `radians` / `covariance` at `"1σ"` (an edge's stated figure) | A 3D RMS (a summary of a standard uncertainty, Type B unless the source states a series) for the edge's position, or a standard uncertainty of its angle. | Absolute (external) positional accuracy, as a standard uncertainty. CE and LE follow from the covariance as above. |
| `pointAccuracy().meters` at `"1σ"` | The root of the trace of a combined covariance: a 3D RMS summary of a combined standard uncertainty. | The 3D RMS error. Derive CE and LE from `covariance` and a local up, not from `meters` alone. |
| `pointAccuracy()` at `"95%"` | An expanded uncertainty by a bounding sphere, coverage at least 0.95 for a normal error. | A 3D 95% radius. It has no CE or LE name; the horizontal and vertical 95% values come from the covariance. |
| `AccuracyStatement.sigma` | Combined standard uncertainty (3D RMS) from the terms that are 1σ. | As `pointAccuracy().meters` at `"1σ"`. |
| `AccuracyStatement.bound`, `GeometryAccuracy.meters` (a bound), `Confidence "max"` | A worst case by linear sum, or a bound taken as a uniform distribution. Not a GUM quantity as a sum. | None. A bound of representation, tessellation or float rounding is a numerical error limit, not a data quality measure of a position. |
| `AccuracyStatement.meters` (the root sum square with bounds taken as 1σ) | A one-number summary that mixes two kinds, "conservative, and not a 1σ" (its own comment). | None. It states no coverage and no distribution, and GUM E.1 argues against a deliberately enlarged figure. |
| `GeometryAccuracy.exact` | The result is computed to float64 rounding: a numerical statement, no measurement uncertainty is involved. | None. |
| `byDefinition` | A convention with no uncertainty to state (an adopted constant). | None. |
| `simulated`, and `NOT_STATED` | No claim. "Can't tell" stays an answer, and nothing turns it into a number. | None. |
| An estimate such as `MOON_ME` (`estimated: true`) | A Type B evaluation by judgment, labeled so. Its "a maximum, taken as 1σ" is an assumption the note states. | A standard uncertainty by estimate; never a CE or LE without its labeled assumption. |

### Two cases from other items

- **CS-1745 (NOAA's VDatum tidal surfaces).** NOAA's published uncertainty (its Table 1, "1σ, random errors only", per the item's report) is a vertical, one-axis figure. CS-1745 combines it with PROJ's stated accuracy by root sum square. A vertical 1σ belongs in the vertical axis of the covariance (an LE), not added into a 3D root-trace as if it were a 3D figure, and PROJ's stated figure carries no coverage that this note has read. Both are "meters" and they are not the same kind. The CS-1745 statement is conservative and says so; the kind mismatch is what to fix when the accuracy type gets its names.
- **Fit residuals.** DE440's lunar laser ranging residual (about 1.3 cm rms, Park et al. 2021) is a statistic of the fit to the ranges. In the VIM's terms that is closer to precision (agreement between observations and a model under stated conditions, VIM 2.15 and its note 1) than to accuracy against the ground. `MOON_ME`'s note already says this; the table above keeps the two apart.

## 4. Precision, accuracy and agreement

- **Accuracy** is closeness of a measured value to a true value (VIM 2.13). The VIM says in the same entry that it "is not a quantity and is not given a numerical quantity value" (note 1). A number we state is an uncertainty at a coverage, or a bound; it is not "the accuracy".
- **Precision** is closeness of agreement between replicate measurements under stated conditions (VIM 2.15), and the VIM warns that it is sometimes wrongly used for accuracy (note 4).
- **Agreement between two computations is neither.** Two routes that round alike, a round trip that returns to its start, or an engine matching another engine, say that two calculations agree. They say nothing about the ground (an example's own words: "agreement with 1.x, not accuracy against the ground"). A written statement that rests on such agreement says "agrees with", not "accurate to".
- **A stated number is the stated one.** Our `accuracy` fields hold an uncertainty at a coverage (or a bound), and the docs call them that. The word `accuracy` stays in names for the reason in section 6, question 3, and never stands for `precision`.

## 5. Findings

1. `meters` at `"1σ"` is a 3D RMS, and its label says "1σ". The numbers are right; the name invites a reader to take it per axis (section 2).
2. Figures of different kinds meet under one name: a per-axis vertical standard uncertainty (NOAA), a 3D RMS (an edge's `meters`), a 3D 95% radius, a bound. The types keep `Confidence` and `confidence` apart, but nothing keeps one-axis and three-axis apart (section 3).
3. `PointAccuracy.meters` at `"95%"` is a sphere of the longest axis, which over-covers by design; it is named "95%" with no mention of the sphere in its name.
4. `Confidence` uses the word the VIM asks us to avoid for a coverage interval (VIM 2.36 note 2).
5. `AccuracyStatement.meters`, kept "for readers that want one number", has no GUM meaning and carries no coverage.
6. Nothing outside the CE and LE factors was computed here: no code, default or number in the repository changed.

## 6. For CS-102's review: proposed names (a question for the owner)

CS-102 settles public names in one review. This is what this note proposes for it. Nothing here is renamed.

**Question 1: What does a position figure's `meters` mean, and does it keep that name?**

- **A. Keep the field and the value; say in its doc that it is the 3D RMS error, the root of the trace of a 1σ covariance, and per axis `meters / √3` if isotropic.** No value moves.
- **B. Keep the value; rename the field to name the kind** (`rms3d`, or `rmsMeters`), so a reader can't take it per axis.
- **C. Make the figure per axis** (a σ with `covariance = σ² I`). Every figure written by hand changes by a factor of √3, so it is a changed default. The cost goes beyond the hand-written figures: the `sigmaOf` factors (`pointAccuracy.ts:282` and `285`), the meters-against-√trace check in `frameAccuracy.ts` (`checkedFigure`), the m²/3 line (`pointAccuracy.ts:554`) and the doc comments all change with it.
- **Recommendation: A now; B when the review decides how fields are named at large.** C is the most honest to the GUM and the most disruptive; take it only if the review wants figures to be per axis everywhere.

**Question 2: What names do the three levels take?**

- **A. Keep `Confidence`, `"1σ" | "95%" | "max"`.**
- **B. Rename the type `Coverage`, and the levels `"standard" | "95%" | "bound"`.** `"standard"` is the standard uncertainty (k = 1); `"95%"` is the coverage probability, with k per axis 1.96 and k 2.7955 in 3D; `"bound"` is the half-width of an assumed uniform distribution, our own name as the GUM names none, and it joins `AccuracyStatement.bound`. Cost: `"max"` is a Type B uniform input, while `AccuracyStatement.bound` (`packages/measure/src/accuracy.ts:77`) is a linear worst-case sum. One name for both blurs a distinction section 2 draws.
- **C. A structured value** (`{ probability, region }`) in place of a string. The most exact; too heavy for edges that state one figure.
- **Recommendation: B.** It drops "confidence" (VIM 2.36 note 2 and 2.37 note 2), keeps the `"95%"` that people read at once, and would make the bound one word in both places, but that is also its cost (see B above). The `Coverage` rename and `"standard"` stand; leave the name of the third level to CS-102's review, which can weigh the blur against the shared word.

**Question 3: Does the word `accuracy` stay in public names** (`FrameAccuracy`, `pointAccuracy`, `AccuracyStatement`, `GeometryAccuracy`)?

- **A. Keep it, and define it in the glossary as "stated uncertainty at a named coverage, or a bound".** The NSSDA says "accuracy" for a number at the 95% level, which is how our readers' standards use it.
- **B. Rename to `uncertainty`**, which is the VIM's word for the number.
- **Recommendation: A.** The VIM's point (accuracy is not a quantity) is made in the docs and in the glossary; renaming the whole surface to match the metrology word costs more than it buys for readers who work to geospatial standards. If the review prefers B, `uncertainty` is the name.

**Question 4: Do named readers for CE and LE join the API?** (CS-245's scope; listed so the names come out of one review.)

- **A. Readers that take a coverage probability:** `horizontalError(p)` and `verticalError(p)`, needing a local up and a normal error, with the NSSDA's factors, and refusing when either is missing. CE90 and LE90 are `p = 0.90`; the NSSDA's 95% values are `p = 0.95`.
- **B. Fixed names** `ce90()`, `le90()`, `ce95()`, `le95()`.
- **C. None now;** the covariance and the factors in this note are enough for an application.
- **Recommendation: A, in CS-245.** A probability argument carries both standards' levels in two functions, and the name CE90 stays in the docs. It adds public API, so it waits for the review.

**Question 5: Who reads ISO 19157?** Its measure names are unconfirmed (section 1). **Recommendation:** the names above stand on the GUM, the VIM and the NSSDA, which were read, so none of them waits for ISO 19157. Someone with access reads the standard's positional accuracy elements and measures before the docs name them, and this note gets its mapping column confirmed or corrected then.

## 7. Where this lands

- **Checked in:** this note and four dated sources in `handbook/src/sources.ts`.
- **Needs no handbook tab change:** nothing the handbook describes changed; its tabs say "accuracy" in the loose sense, and CS-102's outcome decides whether they change.
- **Files for the main session** (listed in CS-1945's report): one decision item for questions 1 to 5, and CS-245's `needs` gaining this note.
