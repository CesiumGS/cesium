import type { ApiRow } from "../apiMap.ts";

// Gallery examples load ion terrain and imagery through a loader the host
// supplies (CS-1750), not with a token of their own.
export default [
  {
    group: "network",
    next: ["ion:resolveIonAsset", "ion:BingImagery"],
    supporting: [],
    status: "new",
    note: "An example in Dyno's gallery asks its host for ion assets (`ExampleContext.ion`) instead of calling `resolveIonAsset` or `BingImagery.fromIon` with a token: the host keeps the credentials, asks the account's token first, retries with CesiumJS's evaluation token after a 401 or a 404, and warns through the Viewer (`\"contentFailed\"`) when a load fails for good. The example never sees a token: it gets `hasIonToken`, whether the person has one, and `scrubIonText`, the host's scrub for its messages. Dyno reaches the Viewer's `contentFailed` by path to do the warning, so the API review decides whether a host application needs a public way to report a failed piece of its own.",
  },
] satisfies readonly ApiRow[];
