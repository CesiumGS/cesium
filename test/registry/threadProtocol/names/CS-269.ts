import type { NameFragment } from "../types.ts";

// Cesium ion as a module (CS-269): its entry's names, and the resolver core
// keeps beside it.
export default {
  ".": {
    type: `
      ContentEntry ContentProfile FixtureReference ResolverCheck
      ResolverDefinition ResolverFixture ResolverReport
    `,
    local: `
      ITwinResolver RESOLVER_CHECKS checkResolver defineResolver
    `,
    engine: `
      ContentLoader
    `,
  },
  ui: {
    local: `
      offlineProfile
    `,
  },
  ion: {
    type: `
      IonAsset IonOptions IonProfileOptions IonResolverOptions
    `,
    local: `
      BingImagery CESIUM_MOON_TERRAIN IonTmsImagery ionDefaults ionProfile
      ionResolver loadIonMoonMap resolveIonAsset
    `,
  },
} satisfies NameFragment;
