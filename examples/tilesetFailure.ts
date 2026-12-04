// Why a tileset an example added didn't load (CS-1704, CS-1740), read from
// the Viewer's own warning with its public API only.

/** The part of a Viewer's warning an example reads. */
interface WarningLike {
  readonly role?: string;
  readonly message: string;
}

/** What the example reads from a Viewer. */
export interface WarningSource {
  readonly warnings: readonly WarningLike[];
}

const GENERIC =
  "a tileset didn't load, so the page goes on without it. The Viewer's notice says why.";

/**
 * The warnings the Viewer holds now: take it before the call that may fail,
 * and pass it to `tilesetFailure` after.
 */
export function warningsSeen(viewer: WarningSource): ReadonlySet<WarningLike> {
  return new Set(viewer.warnings);
}

/**
 * The reason for the failure that just happened. The Viewer warns once per
 * failed tileset, so the warning that wasn't there before the call is this
 * failure's own; one that was already there belongs to an earlier failure
 * and is never shown as this one's. With no new warning (the Viewer was
 * destroyed, or the failure wasn't one it warns about), a generic text. The
 * text names no URL, asset ID or token.
 */
export function tilesetFailure(
  viewer: WarningSource,
  seen: ReadonlySet<WarningLike>,
): string {
  return (
    viewer.warnings.find((w) => w.role === "tileset" && !seen.has(w))
      ?.message ?? GENERIC
  );
}
