// A class the Work page uses has a CSS rule (CS-705). CS-694's merge deleted
// the `.work-roadmap-seg` rule while the item pane still used it, so the
// progress bars lost their fill on main until CS-693 restored it. Every
// check passed, because nothing looked at the stylesheets.
//
// The test reads the Work page's modules (Work.tsx, the work*.tsx views the
// page loads with `import.meta.glob`, and the modules they import from the
// views folder), lists the class names each `className` names, and checks
// that a rule in the page's stylesheets selects each one. The stylesheets
// are the ones those modules import, and dyno.css, which the app loads for
// every page. It reads source text only: no browser, no network.
//
// A class name built at run time (`stage-${slug(st)}`) can't be listed, so
// its fixed parts stand for it: some rule has to select a class of that
// shape. A name made by a helper function (`stageClass(st)`) is out of
// reach, and only the call's own fixed text counts.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));
const views = join(root, "bench/suite/views");
const appStylesheet = join(root, "bench/suite/dyno.css");

// ------------------------------------------------------------ the classes used

/** A class name used in a module, or the shape of one built at run time. */
export interface ClassUse {
  /** The name, or a pattern with `\0` where a run-time part goes. */
  readonly name: string;
  readonly dynamic: boolean;
}

const MARK = "\0";

/** The text a string-valued expression can give, one entry per branch. */
function textsOf(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) {
    return [node.text];
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return textsOf(node.expression);
  }
  if (ts.isConditionalExpression(node)) {
    return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind;
    if (kind === ts.SyntaxKind.PlusToken) {
      // "a-" + x: the text has a run-time part, so it is a shape.
      return textsOf(node.left).flatMap((l) =>
        textsOf(node.right).map((r) => l + r),
      );
    }
    return [...textsOf(node.left), ...textsOf(node.right)];
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap((e) => (ts.isExpression(e) ? textsOf(e) : []));
  }
  if (ts.isCallExpression(node)) {
    // `[...].join(" ")` and `[...].filter(Boolean).join(" ")` list names.
    const callee = node.expression;
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === "join") {
      return textsOf(callee.expression);
    }
    if (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === "filter"
    ) {
      return textsOf(callee.expression);
    }
    return [MARK];
  }
  if (ts.isTemplateExpression(node)) {
    // The fixed text, then each part's alternatives: a part that is a
    // condition between strings gives each string, and any other part
    // is a run-time one.
    let out = [node.head.text];
    for (const span of node.templateSpans) {
      const parts = textsOf(span.expression);
      out = out.flatMap((t) => parts.map((p) => t + p + span.literal.text));
    }
    return out;
  }
  return [MARK];
}

/** The class names a `className` value uses. */
function usesOf(value: ts.Expression): ClassUse[] {
  const uses: ClassUse[] = [];
  const add = (text: string): void => {
    for (const token of text.split(/\s+/)) {
      if (!token) {
        continue;
      }
      const dynamic = token.includes(MARK);
      // A token that is only a run-time part names nothing to look for.
      if (dynamic && token.replaceAll(MARK, "") === "") {
        continue;
      }
      uses.push({ name: token, dynamic });
    }
  };
  for (const text of textsOf(value)) {
    add(text);
  }
  return uses;
}

/** The classes a module's source names in `className` attributes and keys. */
export function classUsesOf(file: string, source: string): ClassUse[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const uses: ClassUse[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isJsxAttribute(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "className" &&
      node.initializer
    ) {
      const init = node.initializer;
      if (ts.isStringLiteral(init)) {
        uses.push(...usesOf(init));
      } else if (ts.isJsxExpression(init) && init.expression) {
        uses.push(...usesOf(init.expression));
      }
    } else if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === "className"
    ) {
      // `slotProps={{ paper: { className: "x" } }}`.
      uses.push(...usesOf(node.initializer));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const seen = new Set<string>();
  return uses.filter((u) => !seen.has(u.name) && !!seen.add(u.name));
}

// ------------------------------------------------------------ the classes styled

/**
 * The class names the selectors of a stylesheet style. A selector that
 * names a class only with a state or an attribute test on it (`.a:hover`,
 * `.a[tabindex]:focus-visible`) styles a case, not the class: the CS-694
 * deletion left one of those behind. A pseudo-element (`.a::before`)
 * does style it.
 */
export function classesStyledBy(css: string): Set<string> {
  const clean = css
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')
    .replace(/url\([^)]*\)/g, "url()");
  const styled = new Set<string>();
  // A selector is the text before a `{`, since the last `;`, `{` or `}`.
  let buffer = "";
  for (const ch of clean) {
    if (ch === ";" || ch === "}") {
      buffer = "";
    } else if (ch === "{") {
      if (!buffer.trimStart().startsWith("@")) {
        for (const m of buffer.matchAll(
          /\.(-?[_a-zA-Z][\w-]*)(?![\w-]|:(?!:)|\[)/g,
        )) {
          styled.add(m[1]!);
        }
      }
      buffer = "";
    } else {
      buffer += ch;
    }
  }
  return styled;
}

// ------------------------------------------------------------ the check

/** The classes in `uses` that no class in `styled` answers. */
export function unstyled(
  uses: readonly ClassUse[],
  styled: ReadonlySet<string>,
  allow: ReadonlySet<string> = new Set(),
): string[] {
  const missing = new Set<string>();
  for (const use of uses) {
    if (allow.has(use.name)) {
      continue;
    }
    if (!use.dynamic) {
      if (!styled.has(use.name)) {
        missing.add(use.name);
      }
      continue;
    }
    const escaped = use.name
      .split(MARK)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".+");
    const shape = new RegExp(`^${escaped}$`);
    if (![...styled].some((s) => shape.test(s))) {
      missing.add(use.name.replaceAll(MARK, "${…}"));
    }
  }
  return [...missing].sort();
}

/** The `.tsx` and `.ts` modules `file` imports from the views folder. */
function importsOf(file: string, source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/\bfrom\s*["'](\.\/[^"']+)["']/g)) {
    out.push(join(dirname(file), m[1]!));
  }
  return out;
}

/** The Work page's modules, and the stylesheets they import. */
function pageModules(): { modules: Map<string, string>; sheets: string[] } {
  const modules = new Map<string, string>();
  const sheets = new Set<string>([appStylesheet]);
  // Work.tsx loads every ./work*.tsx view with `import.meta.glob`.
  const queue = [
    join(views, "Work.tsx"),
    ...readdirSync(views)
      .filter((f) => /^work.*\.tsx$/.test(f))
      .map((f) => join(views, f)),
  ];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (modules.has(file)) {
      continue;
    }
    const source = readFileSync(file, "utf8");
    modules.set(file, source);
    for (const m of source.matchAll(/^import\s+["'](\.\/[^"']+\.css)["']/gm)) {
      sheets.add(join(dirname(file), m[1]!));
    }
    queue.push(...importsOf(file, source));
  }
  return { modules, sheets: [...sheets] };
}

/**
 * Classes that have no rule of their own, each with its reason: the page's
 * wrappers, parts of a line and state markers. A new class with no rule
 * fails the test, so add it here only when it is meant to be bare.
 */
const UNSTYLED = new Map<string, string>([
  // A wrapper or a name for a region: its children carry the styling.
  ...[
    "page",
    "page-content",
    "work-roadmap",
    "work-view",
    "work-group",
    "work-cfd",
    "work-changes-modes",
    "work-changes-section",
    "work-flow-exceptions",
    "work-flow-group",
    "work-flow-stages",
    "work-health-checks",
    "work-path-card",
    "flow-card",
  ].map((c): [string, string] => [
    c,
    "a region's name; its children are styled",
  ]),
  // A part of a line or a heading, styled by its container's rule.
  ...[
    "f-source",
    "hover-card-slip",
    "work-health-kind-head",
    "work-health-unread-name",
    "work-move-first",
    "work-move-second",
    "work-move-group-name",
    "work-projects-lands",
    "work-proposed-name",
    "work-proposed-sep",
    "work-rms-count",
    "work-trail-clear",
    "work-tree-item",
  ].map((c): [string, string] => [
    c,
    "a part of a line; its container is styled",
  ]),
  // A state on an element, with no rule of its own.
  ...["has-ready", "held", "is-milestone", "is-recommended", "change"].map(
    (c): [string, string] => [c, "a state marker with no rule"],
  ),
]);

describe("the Work page's CSS rules (CS-705)", () => {
  const { modules, sheets } = pageModules();
  const uses = [...modules].flatMap(([file, source]) =>
    classUsesOf(file, source),
  );
  const styled = new Set(
    sheets.flatMap((s) => [...classesStyledBy(readFileSync(s, "utf8"))]),
  );

  it("reads the page's modules, the sheets they import and many classes", () => {
    const names = [...modules.keys()].map((f) => relative(views, f));
    expect(names).toContain("Work.tsx");
    expect(names).toContain("workOrder.tsx");
    expect(names).toContain("HoverCard.tsx");
    expect(sheets.map((s) => relative(root, s))).toEqual(
      expect.arrayContaining([
        "bench/suite/dyno.css",
        "bench/suite/views/work.css",
        "bench/suite/views/hoverCard.css",
      ]),
    );
    expect(uses.length).toBeGreaterThan(500);
    expect(uses.some((u) => u.name === "work-roadmap-seg")).toBe(true);
    expect(styled.has("work-roadmap-seg")).toBe(true);
  });

  it("has a rule for every class a module uses, naming each that has none", () => {
    expect(unstyled(uses, styled, new Set(UNSTYLED.keys()))).toEqual([]);
  });

  it("has no allowlist entry that a rule now answers or no module uses", () => {
    const used = new Set(uses.map((u) => u.name));
    const stale = [...UNSTYLED.keys()].filter(
      (name) => styled.has(name) || !used.has(name),
    );
    expect(stale).toEqual([]);
  });

  it("would have caught the deleted .work-roadmap-seg rule (CS-694)", () => {
    // A scratch copy of the sheets, in memory, without the class's own
    // rule (the one the deletion took). Its state rules stay, as they did.
    const without = sheets.flatMap((s) => {
      const css = readFileSync(s, "utf8");
      const kept = css.replace(
        /^\.work-roadmap-seg \{[^{}]*\}/gm,
        "/* deleted */",
      );
      return [...classesStyledBy(kept)];
    });
    expect(unstyled(uses, new Set(without), new Set(UNSTYLED.keys()))).toEqual([
      "work-roadmap-seg",
    ]);
  });
});

describe("listing the classes of a module", () => {
  const listed = (source: string) =>
    classUsesOf("x.tsx", source).map((u) =>
      u.dynamic ? u.name.replaceAll(MARK, "*") : u.name,
    );

  it("lists a string, a template's fixed names and the shape of a built name", () => {
    expect(
      listed(
        'const a = <i className="one two" />; const b = <i className={`three${x ? " four" : ""} five-${y} ${z}`} />;',
      ),
    ).toEqual(["one", "two", "three", "four", "five-*"]);
  });

  it("lists both branches of a condition and the entries of an array", () => {
    expect(
      listed(
        'const a = <i className={ok ? "yes" : undefined} />; const b = <i className={["x", ok ? "y" : "", `k-${n}`].join(" ")} />;',
      ),
    ).toEqual(["yes", "x", "y", "k-*"]);
  });

  it("lists a className key in an object and ignores other props", () => {
    expect(
      listed(
        'const a = { slotProps: { paper: { className: "pop" } } }; const b = <i title="no" id="no" />;',
      ),
    ).toEqual(["pop"]);
  });
});

describe("reading a stylesheet", () => {
  it("lists the classes in selectors, however nested, but not those only in a state test", () => {
    const css = `
      /* .gone { } */
      .a, .b:hover > .c[data-x=".no"] { color: red; background: url(x.png); width: 1.5em }
      @media (min-width: 40em) { .d:not(.e) { margin: 0 } }
      .f { &.g { top: 0 } }
      .h:hover, .i[data-x]:focus-visible, .j:first-child { top: 0 }
      .k::before, .l:not(.m):hover { top: 0 }
    `;
    expect([...classesStyledBy(css)].sort()).toEqual([
      "a",
      "e",
      "f",
      "g",
      "k",
      "m",
    ]);
  });
});

describe("telling which classes have no rule", () => {
  const styled = new Set(["has-rule", "stage-done", "stage-ready"]);
  const used = (name: string, dynamic = false): ClassUse => ({
    name,
    dynamic,
  });

  it("names each class with no rule, once, in order", () => {
    expect(
      unstyled(
        [used("has-rule"), used("zeta"), used("alpha"), used("zeta")],
        styled,
      ),
    ).toEqual(["alpha", "zeta"]);
  });

  it("needs some rule of a built name's shape", () => {
    expect(
      unstyled(
        [used(`stage-${MARK}`, true), used(`kind-${MARK}`, true)],
        styled,
      ),
    ).toEqual(["kind-${…}"]);
  });

  it("lets the allowlist name a class that is deliberately unstyled", () => {
    expect(unstyled([used("hook")], styled, new Set(["hook"]))).toEqual([]);
  });
});
