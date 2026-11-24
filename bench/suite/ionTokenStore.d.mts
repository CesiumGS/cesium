/** The ion token pasted in Dyno, saved on this machine (ionTokenStore.mjs). */
import type { IncomingMessage, ServerResponse } from "node:http";

type Env = Record<string, string | undefined>;

export const TOKEN_ENDPOINT: string;
export const TOKEN_HEADER: string;
export const MAX_TOKEN_BODY: number;
export function tokenStoreFile(env?: Env): string;
export function plausibleToken(token: unknown): token is string;
export function readSavedToken(env?: Env): string | undefined;
export function writeSavedToken(token: string, env?: Env): void;
export function clearSavedToken(env?: Env): void;
export function hasSavedToken(env?: Env): boolean;
export function hostName(host: string | undefined): string | undefined;
export function fromThisMachine(req: IncomingMessage): boolean;
export function tokenStoreHandler(options?: {
  prefix?: string;
  env?: Env;
}): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
export function ionTokenStore(options?: { prefix?: string; env?: Env }): {
  name: string;
  apply: "serve";
  configureServer(server: {
    middlewares: { use(handler: unknown): void };
  }): void;
};
