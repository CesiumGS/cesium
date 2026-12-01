// A PostCSS plugin that scopes a stylesheet to one container, so the handbook's
// styles, written for a page of their own, can sit inside Dyno's Docs page
// without touching Dyno's (CS-1145). Selectors gain the scope as an ancestor;
// `html`, `body` and `:root` become the scope itself (at no specificity); a selector that opens on
// an attribute of an outer element (`[data-theme="dark"] .bars`, StrataKit's
// color scheme) keeps that element outside the scope.

/** One selector, scoped. */
export function scopeSelector(selector, scope) {
  const sel = selector.trim();
  if (sel === "") {
    return sel;
  }
  // `html`, `body`, `:root`, with what follows them, are the scope itself, at
  // no specificity, so the page that hosts the scope can still set its own.
  const root = /^(?:html|body|:root)((?:\[[^\]]*\]|:[a-z-]+(?:\([^)]*\))?)*)(\s.*)?$/.exec(
    sel,
  );
  if (root) {
    const attrs = root[1] ?? "";
    const rest = root[2] ?? "";
    return attrs.startsWith("[data-")
      ? `${attrs} :where(${scope})${rest}`
      : `:where(${scope})${attrs}${rest}`;
  }
  // An outer element's attribute first: the scope goes after it.
  const outer = /^(\[data-[^\]]*\])\s+(.+)$/.exec(sel);
  if (outer) {
    return `${outer[1]} ${scope} ${outer[2]}`;
  }
  return `${scope} ${sel}`;
}

/** A selector list, scoped: commas inside brackets and parentheses stay put. */
export function scopeSelectorList(list, scope) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(" || c === "[") {
      depth++;
    } else if (c === ")" || c === "]") {
      depth--;
    } else if (c === "," && depth === 0) {
      parts.push(list.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(list.slice(start));
  return parts.map((p) => scopeSelector(p, scope)).join(", ");
}

/**
 * `scope` is a selector (`.docs-root`); `include` matches the stylesheets'
 * file names. Other stylesheets pass through untouched.
 */
export function scopeCss({ scope, include }) {
  return {
    postcssPlugin: "scope-css",
    Once(root, { result }) {
      const from = (result.opts.from ?? "").split("?")[0].replaceAll("\\", "/");
      if (!include.test(from)) {
        return;
      }
      root.walkRules((rule) => {
        let parent = rule.parent;
        while (parent && parent.type !== "root") {
          if (parent.type === "atrule" && /keyframes$/i.test(parent.name)) {
            return;
          }
          parent = parent.parent;
        }
        rule.selector = scopeSelectorList(rule.selector, scope);
      });
    },
  };
}
scopeCss.postcss = true;
