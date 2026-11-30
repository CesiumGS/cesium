// The pick seam's detector (test/pickSeam.test.ts, CS-1607): only the pick
// query service settles a pick (docs/design/pick-query-service.md,
// section 1), only the renderer tier touches a pick's readback, and a pick
// is encoded only behind `RenderDevice.encodePicks` (CS-1608). It reads the
// TypeScript checker's view, so a resolver or a readback held under any
// name counts.
import ts from "typescript";

/** The answers a pick settles with: a resolver is what hands one over. */
const ANSWERS = /\b(PickResult|PickPositionResult|CorePick|PickOutcome)\b/;

/** Where the renderer's pick readbacks are declared, and their names there. */
const READBACKS: Readonly<Record<string, ReadonlySet<string>>> = {
  "render/view/picks.ts": new Set(["readback"]),
  "render/view/pickDomain.ts": new Set(["readback"]),
  "render/view/engineRaster.ts": new Set([
    "picks",
    "pickReadback",
    "queuedPicks",
  ]),
};

/**
 * The renderer's pick encoders, by the file that declares them: a call of
 * one from outside the files that make up the device's tick (`ENCODERS`)
 * encodes or reads back a pick outside `encodePicks`.
 */
const ENCODE_FUNCTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  "render/view/picks.ts": new Set([
    "queuePicks",
    "takeQueued",
    "failUnsubmitted",
    "encodeQueued",
    "encodePick",
    "encodeIdlePicks",
    "resolvePicks",
  ]),
  "render/view/pickDomain.ts": new Set([
    "encodeDomainPick",
    "readDomain",
    "pickDomainResources",
  ]),
};

/** The pick pipelines, declared on the render context. */
const PICK_PIPELINES = new Set(["pick", "pickGather", "pickTriangle"]);

/** Where `encodePicks` is called: the pick query service's `serve`. */
const SEAM_METHOD = "encodePicks";

/** A finding: its line, and what was found there. */
export interface PickSeamFinding {
  readonly line: number;
  readonly what: string;
}

/** Whether a function returning `type` returns nothing (`void`, or `void | undefined` from an optional call). */
function returnsNothing(type: ts.Type): boolean {
  const parts = type.isUnion() ? type.types : [type];
  return (
    parts.some((t) => (t.flags & ts.TypeFlags.Void) !== 0) &&
    parts.every(
      (t) => (t.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)) !== 0,
    )
  );
}

/** Whether `type`, or any part of it, names a pick's answer. */
function namesAnswer(checker: ts.TypeChecker, type: ts.Type): boolean {
  return ANSWERS.test(
    checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation),
  );
}

/**
 * Each place in `file` that settles a pick: a promise of a pick's answer
 * made there (`new Promise`, `Promise.resolve`), a call of a function that
 * takes a pick's answer and returns nothing (a resolver, under any name),
 * or a registry of pending picks settled (`PendingOperations.settle` and
 * `settleAll` on one whose operations are picks).
 */
export function pickResolvers(
  program: ts.Program,
  file: ts.SourceFile,
): PickSeamFinding[] {
  const checker = program.getTypeChecker();
  const out: PickSeamFinding[] = [];
  const at = (node: ts.Node) =>
    file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  const visit = (node: ts.Node): void => {
    if (
      ts.isNewExpression(node) &&
      node.expression.getText(file) === "Promise" &&
      namesAnswer(checker, checker.getTypeAtLocation(node))
    ) {
      out.push({ line: at(node), what: "makes a promise of a pick" });
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(file);
      const target = node.expression;
      if (
        callee === "Promise.resolve" &&
        namesAnswer(checker, checker.getTypeAtLocation(node))
      ) {
        out.push({ line: at(node), what: "makes a promise of a pick" });
      } else if (
        ts.isPropertyAccessExpression(target) &&
        (target.name.text === "settle" || target.name.text === "settleAll") &&
        /\bPendingOperations<.*\bPickOutcome\b/.test(
          checker.typeToString(
            checker.getTypeAtLocation(target.expression),
            undefined,
            ts.TypeFormatFlags.NoTruncation,
          ),
        )
      ) {
        out.push({ line: at(node), what: `settles a pick (${callee})` });
      } else {
        const signature = checker.getResolvedSignature(node);
        const returns =
          signature && checker.getReturnTypeOfSignature(signature);
        if (
          signature &&
          returns &&
          returnsNothing(returns) &&
          signature.parameters.length > 0 &&
          signature.parameters.some((p) =>
            namesAnswer(checker, checker.getTypeOfSymbolAtLocation(p, node)),
          )
        ) {
          out.push({ line: at(node), what: `settles a pick (${callee})` });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/**
 * Each access in `file` to a pick's readback: the renderer's pending picks
 * and their readbacks (`EngineRaster.picks`, `PendingPick.readback`,
 * `PendingDomain.readback`) and its readback pool.
 */
export function pickReadbacks(
  program: ts.Program,
  file: ts.SourceFile,
): PickSeamFinding[] {
  const checker = program.getTypeChecker();
  const out: PickSeamFinding[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) {
      const symbol = checker.getSymbolAtLocation(node.name);
      for (const declaration of symbol?.declarations ?? []) {
        const where = declaration
          .getSourceFile()
          .fileName.replaceAll("\\", "/");
        const names = Object.entries(READBACKS).find(([path]) =>
          where.endsWith(`/packages/core/src/${path}`),
        )?.[1];
        if (names?.has(node.name.text)) {
          out.push({
            line:
              file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
            what: `touches a pick readback (${node.getText(file)})`,
          });
          break;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/** The declaring file of `symbol` (an alias followed), relative to the core's sources. */
function declaredIn(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): { where: string; name: string }[] {
  if (!symbol) {
    return [];
  }
  const target =
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  return (target.declarations ?? []).map((declaration) => ({
    where: declaration.getSourceFile().fileName.replaceAll("\\", "/"),
    name: target.name,
  }));
}

/**
 * Each place in `file` that encodes a pick, or reads one back through the
 * renderer's pick encoders, outside the one seam: a call of
 * `encodePicks` (`RenderDevice`'s seam call), a call of one of the
 * renderer's pick encoders (`ENCODE_FUNCTIONS`), or an access to a pick
 * pipeline (`pick`, `pickGather`, `pickTriangle` of the render context). The
 * caller decides which files may: the pick query service calls `encodePicks`,
 * and the renderer's own files call their encoders.
 */
export function pickEncodes(
  program: ts.Program,
  file: ts.SourceFile,
): PickSeamFinding[] {
  const checker = program.getTypeChecker();
  const out: PickSeamFinding[] = [];
  const at = (node: ts.Node) =>
    file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name
        : node.expression;
      if (ts.isIdentifier(callee)) {
        if (callee.text === SEAM_METHOD) {
          out.push({
            line: at(node),
            what: `calls the encode seam (${node.expression.getText(file)})`,
          });
        } else {
          for (const found of declaredIn(
            checker,
            checker.getSymbolAtLocation(callee),
          )) {
            const names = Object.entries(ENCODE_FUNCTIONS).find(([path]) =>
              found.where.endsWith(`/packages/core/src/${path}`),
            )?.[1];
            if (names?.has(found.name)) {
              out.push({
                line: at(node),
                what: `encodes a pick outside encodePicks (${node.expression.getText(file)})`,
              });
              break;
            }
          }
        }
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      PICK_PIPELINES.has(node.name.text)
    ) {
      const symbol = checker.getSymbolAtLocation(node.name);
      if (
        (symbol?.declarations ?? []).some((d) =>
          d
            .getSourceFile()
            .fileName.replaceAll("\\", "/")
            .endsWith("/packages/core/src/scene/RenderContext.ts"),
        )
      ) {
        out.push({
          line: at(node),
          what: `uses a pick pipeline (${node.getText(file)})`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}
