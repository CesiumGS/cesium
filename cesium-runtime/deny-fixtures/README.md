# Fixtures for the cargo-deny self-test (CS-2005)

`node scripts/deny.mjs --fixtures` checks that the policy in `../deny.toml` fails what it must. It runs offline, and CI runs it in the `runtime` job before the real check.

- `advisory-db/` is a one-advisory RustSec database. `RUSTSEC-2099-0001` is invented (the year 2099, an `example.invalid` URL) and names adler2, a crate in the workspace's lock. The script copies the database into a temporary Git repository and points cargo-deny at it, so the real workspace must fail the advisory check, and must pass it against the same database without the advisory.
- `unsound-advisory-db/` is another one-advisory database. `RUSTSEC-2099-0002`, also invented, marks adler2 unsound. adler2 is a transitive dependency, so the workspace must fail it: unsound and unmaintained advisories count anywhere in the tree, not only on the workspace's direct dependencies. The script first checks that no workspace crate depends on adler2 directly.
- `mpl-crate/` is a package that depends on `mpl-lib`, a crate that declares `MPL-2.0`. It is a workspace of its own, apart from the runtime's, and must fail the license check under `../deny.toml`. The same fixture under `../tools/cbindgen/deny.toml` (cbindgen's build-only policy) must fail as well: its one MPL exception names cbindgen and nothing else.

None of the fixtures is ever built or linked.
