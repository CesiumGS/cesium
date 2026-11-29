# Registry fragments

Some tests check a shared table against the source: every thread kind, every
public type in the handbook's comparison, every folder of the core in a layer,
every example's reach past the public API. Each table is a folder of fragments,
one file per item or module, and the test reads them all (CS-1496). A branch
adds a fragment of its own and edits no shared table, so two branches that each
add one merge in either order and stay green.

A fragment is a `.ts` file whose default export is its rows. It imports types
only (`import type`), so it loads from any folder. Name it for your item (for
example `CS-1500.ts`). Files load in name order, and a row two fragments both
list fails the registry's check by name.

| You added or changed                          | Add a fragment to                                              | Its default export                                              |
| --------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------- |
| An export of a package                        | `threadProtocol/names/`                                        | `{ "<entry>": { <thread kind>: "Name Name" } }`                 |
| A public member of an engine type             | `threadProtocol/members/`                                      | `{ "<entry>": { Owner: { <member kind>: "name name" } } }`      |
| A folder of `packages/core/src`               | `layerKnowledge/outside/` (or a layer, in `layerKnowledge.ts`) | `{ folder, why }`                                               |
| A breach of a layer's blind side              | `layerKnowledge/breaches/`                                     | a `Breach`: layer, leaks by file, the move, what it breaks      |
| A promotion, demotion or open question        | `apiMoves/moves/`                                              | `{ list, move }`, with an ID that names your item (`P-CS-1500`) |
| An example import past the public API         | `apiMoves/reaches/`                                            | `{ "<file>": { names, move } }`                                 |
| A public name an example imports by path      | `apiMoves/pathPairs/`                                          | `{ "<area>": <count> }` (a count lives in one area's file)      |
| A module a bench file reaches                 | `apiMoves/bench/`                                              | `{ "<file>": ["<package>/<module>"] }`                          |
| A row of the handbook's 1.x to 2.0 comparison | `handbook/src/apiMap/`                                         | a list of `ApiRow`s, in any groups                              |

The types are in each registry's `types.ts`; the thread protocol's are in
`packages/core/src/thread/protocol.ts`. A change to a row that exists edits the
fragment that holds it. Two branches that change the same row still conflict, as
they should.

`test/registryFragments.test.ts` merges two branches' fragments in a temporary
repository, in both orders, and reads the result.
