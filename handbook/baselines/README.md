# RTX baselines

The place for baseline runs of the scene catalog, from the RTX machine. The
Benchmarks tab lists each `*.json` here by name, date and note, and shows the
engine suites' latest results from `bench/results` beside them.

On the RTX machine:

```sh
npx @cesium/dyno status
npx @cesium/dyno lab baseline alloc hitch instances lod selection
npx @cesium/dyno measure start suite --tier full --caller <you>
```

Pin the catalog run with `npx @cesium/dyno pin <run-id>`. The Benchmarks tab
lists pinned runs from Dyno's results store by run ID, date and verdict in
words, with no measured values, so there is nothing to copy here. Then restart
Dyno's server, or run `npm run handbook:data`, to read it into the Docs page.

The first baseline should also settle what the tab summarizes from these files
(per-scene verdicts, say), because their schema (`bench/suite/schema.ts`) is
richer than a list of names. Commit only files with no private content: the
catalog can hold private scenes, whose names and manifests stay out of this
repository.
