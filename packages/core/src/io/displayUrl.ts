/**
 * The one way the engine shows a URL (CS-1626, `docs/design/request-path.md`,
 * "The display function"). Every URL in engine-made text (an error's
 * message, a warning, an event, the inspector, a log line, a worker's
 * message, a name made from a URL) goes through `displayUrl`;
 * `test/displaySeam.test.ts` fails on a URL put into a message raw.
 *
 * **Names are kept, values never.** The engine can't tell a secret value
 * from another, so it elides every query value, with no list of names. A
 * part with no `=`, or with `=` and nothing after it (`?secret=`), is elided
 * whole, since its name may be the token, and so is a name over 32
 * characters.
 *
 * **The path is shown,** percent-encoded as the URL holds it, because a path
 * is how a person finds a failing resource. That is its limit: a token in a
 * path segment is shown. The other limit is the platform's: Resource Timing
 * entries show every raw URL to any script in the page, and no engine can
 * hide them. User information and the fragment are never shown, nor is any
 * header value.
 */

/** What a URL that doesn't parse shows as. */
const UNPARSED = "(a URL that doesn't parse)";

/** The longest query name kept; a longer one is elided with its value. */
const MAX_NAME = 32;

/**
 * `url` as engine-made text shows it: the origin, the path and the query's
 * names, with every value elided (`…`). A `data:` URL keeps its media type,
 * a `blob:` URL its origin, a `file:` URL its last path segment, and any
 * other scheme only its name.
 */
export function displayUrl(url: string | URL): string {
  let parsed: URL;
  try {
    parsed = new URL(String(url), globalThis.location?.href);
  } catch {
    return UNPARSED;
  }
  switch (parsed.protocol) {
    case "http:":
    case "https:":
      return `${parsed.protocol}//${parsed.host}${parsed.pathname}${displayQuery(parsed.search)}`;
    case "data:": {
      const text = parsed.href.slice("data:".length);
      const comma = text.indexOf(",");
      const meta = comma < 0 ? "" : text.slice(0, comma);
      const semicolon = meta.indexOf(";");
      const media = semicolon < 0 ? meta : meta.slice(0, semicolon);
      return `data:${media},…`;
    }
    case "blob:": {
      let origin: string | undefined;
      try {
        origin = new URL(parsed.pathname).origin;
      } catch {
        origin = undefined;
      }
      return origin && origin !== "null" ? `blob:${origin}/…` : "blob:…";
    }
    case "file:": {
      const last = parsed.pathname.slice(parsed.pathname.lastIndexOf("/") + 1);
      return `file:///…/${last}`;
    }
    default:
      return `${parsed.protocol}…`;
  }
}

/** A query (`URL.search`) with its names kept and its values elided. */
function displayQuery(search: string): string {
  if (search.length <= 1) {
    return "";
  }
  const parts: string[] = [];
  for (const part of search.slice(1).split("&")) {
    if (part === "") {
      continue;
    }
    const eq = part.indexOf("=");
    const name = eq < 0 ? "" : part.slice(0, eq);
    const value = eq < 0 ? "" : part.slice(eq + 1);
    parts.push(
      name === "" || value === "" || name.length > MAX_NAME ? "…" : `${name}=…`,
    );
  }
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}
