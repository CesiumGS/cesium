// Types for storage/events.mjs (the tests).
export type EventKind =
  | "triage"
  | "annotation"
  | "label"
  | "pin"
  | "approval"
  | "pruned";
export const EVENT_KINDS: EventKind[];
export interface StoreEvent {
  format?: number;
  kind: EventKind;
  subject: string;
  at: string;
  device: string | null;
  value: unknown;
  file: string;
}
export interface Folded {
  kind: EventKind;
  subject: string;
  value: unknown;
  at: string;
  device: string | null;
  history: { value: unknown; at: string; device: string | null }[];
}
export function writeEvent(
  store: string,
  device: string,
  event: { kind: EventKind; subject: string; value: unknown; at?: Date },
): StoreEvent;
export function readEvents(store: string, kind?: EventKind): StoreEvent[];
export function foldEvents(
  events: StoreEvent[],
  earlier?: StoreEvent[],
): Map<string, Folded>;
export function foldKind(
  store: string,
  kind: EventKind,
  earlier?: StoreEvent[],
): Map<string, Folded>;
export function hasEvents(store: string): boolean;
