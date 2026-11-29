// Types for storage/judgments.mjs (the dev server and the tests).
import type { Folded, StoreEvent } from "./events.mjs";
type Env = Record<string, string | undefined>;
/* eslint-disable @typescript-eslint/no-explicit-any -- judgments are JSON */
export function thisDevice(env?: Env): string | undefined;
export function triageState(results: string): Map<string, Folded>;
export function readTriage(results: string): Record<string, any>;
export function triagePatch(
  results: string,
  patch: Record<string, unknown>,
): Record<string, any>;
export function saveTriage(
  results: string,
  patch: Record<string, unknown>,
  env?: Env,
  at?: Date,
): StoreEvent[] | undefined;
export function legacyTriageAfter(
  results: string,
  patch: Record<string, unknown>,
): Record<string, any>;
export function triagePostPatch(body: unknown): unknown;
export function planTriage(
  results: string,
  patch: Record<string, unknown>,
): { apply: Record<string, any>; skipped: string[] };
export function postTriage(
  results: string,
  body: unknown,
  env?: Env,
  at?: Date,
): { status: 204; body: undefined } | { status: 200; body: { skipped: string[] } };
export function reviewState(results: string): Map<string, Folded>;
export function withReviews<T>(record: T, runName: string, reviews: Map<string, Folded>): T & { checks: any[] };
export function saveReview(
  results: string,
  review: { run: string; key: string; review: Record<string, unknown> },
  env?: Env,
  at?: Date,
): StoreEvent | undefined;
export function foldPins(results: string, legacy: Map<string, string | null>): Map<string, string | null>;
export function savePin(
  results: string,
  id: string,
  pinned: string | undefined,
  env?: Env,
  at?: Date,
): StoreEvent | undefined;
export function readAnnotations(results: string): any[];
export function saveAnnotation(
  results: string,
  note: Record<string, unknown>,
  env?: Env,
  at?: Date,
): StoreEvent | undefined;
export function labelState(results: string): Map<string, Folded>;
