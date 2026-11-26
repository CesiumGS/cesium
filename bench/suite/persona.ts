import {
  personas,
  type PersonaName,
} from "../../packages/core/src/profile/personas.ts";

const SESSION_ITEM = "dyno.persona";

const isPersona = (name: string): name is PersonaName =>
  Object.hasOwn(personas, name);

/**
 * The page's `?persona=` (before the `#`), read when this module first loads:
 * Dyno's hash router rewrites the URL at startup, dropping it. app.tsx
 * imports this module first so it is read before that. As `?limits=` is, it
 * is kept for the browser tab's session (a reload after the router's rewrite
 * would lose it otherwise); `?persona=` with no value goes back to the
 * device as it is. It is never hidden: the inspector's header names it while
 * it runs. WebGPU personas only: Dyno's pages need the WebGPU renderer, and
 * the WebGL 2 personas have their own page (bench/webgl2Probe.html).
 */
const fromPage = ((): PersonaName | undefined => {
  try {
    const value = new URLSearchParams(location.search).get("persona");
    if (value === "") {
      sessionStorage.removeItem(SESSION_ITEM);
      return undefined;
    }
    if (value !== null) {
      if (isPersona(value)) {
        sessionStorage.setItem(SESSION_ITEM, value);
        return value;
      }
      sessionStorage.removeItem(SESSION_ITEM);
      console.warn(
        `[dyno] ?persona=${value} is not a WebGPU persona (${Object.keys(personas).join(", ")}); the device runs as it is.`,
      );
      return undefined;
    }
    const kept = sessionStorage.getItem(SESSION_ITEM);
    return kept !== null && isPersona(kept) ? kept : undefined;
  } catch {
    return undefined;
  }
})();

/**
 * The persona Dyno's 2.0 engines emulate, as `Engine.create` options: the
 * page's `?persona=`, e.g. `/?persona=intel-uhd-4k#/viewer` to see the look
 * on this machine with what that device lacks hidden
 * (docs/superpowers/plans/2026-11-13-engine-profiles.md, section 5). Empty
 * without one.
 */
export function personaOption(): { emulate?: PersonaName } {
  return fromPage === undefined ? {} : { emulate: fromPage };
}
