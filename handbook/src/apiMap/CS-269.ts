import type { ApiRow } from "../apiMap.ts";

// Content profiles and resolvers for every provider (CS-269 round 2,
// docs/design/content-profiles.md).
export default [
  {
    group: "network",
    next: [
      "ContentProfile",
      "defineResolver",
      "checkResolver",
      "ion:ionProfile",
    ],
    supporting: [
      "ContentEntry",
      "ContentLoader",
      "ResolverDefinition",
      "ResolverFixture",
      "FixtureReference",
      "ResolverReport",
      "ResolverCheck",
      "RESOLVER_CHECKS",
      "ion:IonProfileOptions",
    ],
    status: "new",
    note: "A Viewer's default content is data: a content profile lists references by role (terrain, imagery, night lights, the Moon's map) and the resolvers they need. ion's profile is one, a host's own service another, and with none the Viewer shows the offline profile. A profile's resolvers are asked first for its Viewer's opens and are never added to the engine, so two Viewers with two profiles can share one. A provider writes its resolver with `defineResolver`, whose results come in through the trust boundary, and proves it with `checkResolver`, the conformance kit, in whatever test runner it uses.",
  },
] satisfies readonly ApiRow[];
