import type { Tools } from "./nodeTools.mjs";

/** The packages ordered so each follows the siblings it depends on. */
export function publishOrder<
  T extends {
    manifest: {
      name: string;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
  },
>(packages: readonly T[]): T[];

/** The `latest` npm has for `name`, or undefined when the name isn't published. */
export function publishedLatest(name: string, tools?: Tools): string | undefined;
