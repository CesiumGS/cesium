// Types for storage/outbox.mjs (the tests).
export function addToOutbox(store: string, names: string[], at?: Date): void;
export function readOutbox(store: string): string[];
