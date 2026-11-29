/**
 * The `.env.local` names no build may hold (CS-359, after CS-1127): the ion
 * token and the two share keys. Each is read only in development or as a
 * pasted value, and a headless Dyno run seeds it into its pages at run time.
 * One list for `keepEnvSecretsOut` (the Vite plugin), the frozen benchmark
 * build's guard and the env-file copies; names only, never a value.
 */
export const ION_TOKEN_NAME = "VITE_ION_TOKEN";

/** The Google Maps Map Tiles API key, and the iTwin share key. */
export const SHARE_KEY_NAMES = [
  "VITE_GOOGLE_MAPS_KEY",
  "VITE_ITWIN_SHARE_KEY",
] as const;

export const BUILD_SECRET_NAMES: readonly string[] = [
  ION_TOKEN_NAME,
  ...SHARE_KEY_NAMES,
];
