// The pick seam's detector (test/pickSeam.test.ts, CS-1607): only the pick
// query service settles a pick (docs/design/pick-query-service.md,
// section 1), and only the renderer tier touches a pick's readback. It
// reads the TypeScript checker's view, so a resolver or a readback held
// under any name counts.
import ts from "typescript";

/** The answers a pick settles with: a resolver is what hands one over. */
const ANSWERS = /\b(PickResult|PickPositionResult|CorePick|PickOutcome)\b/;

/** Where the renderer's pick readbacks are declared, and their names there. */
const READBACKS: Readonly<Record<string, ReadonlySet<string>>> = {
  "render/view/picks.ts": new Set(["readback"]),
  "render/view/pickDomain.ts": new Set(["readback"]),
  "render/view/engineRaster.ts": new Set(["picks", "pickReadback"]),
};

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
