// The GPU-destroy seam's detector (test/gpuDestroySeam.test.ts, CS-972):
// every destroy of a GPU buffer, texture or query set in packages/core/src
// goes through `destroyGpu` and the realm's deferred list
// (gpu/deferredDestroys.ts, which every render context's `destroys` is), so
// none lands while a tick's command buffers are recorded. It reads the TypeScript checker's view, so
// a buffer held under any name, in a field, a map or a union, counts.
import ts from "typescript";

/** The WebGPU types whose `destroy()` frees GPU memory a submit may bind. */
const DESTROYED = new Set(["GPUBuffer", "GPUTexture", "GPUQuerySet"]);

/** Whether `type`, or a member of its union, is one of them. */
function isGpuResource(type: ts.Type): boolean {
  return (type.isUnion() ? type.types : [type]).some((t) =>
    DESTROYED.has((t.aliasSymbol ?? t.getSymbol())?.getName() ?? ""),
  );
}

/**
 * Each direct destroy of a GPU buffer, texture or query set in `file`, as
 * "<line> <receiver>": a call `x.destroy()` or `x?.destroy()` whose
 * receiver's type is one.
 */
export function gpuDestroys(
  program: ts.Program,
  file: ts.SourceFile,
): { line: number; receiver: string }[] {
  const checker = program.getTypeChecker();
  const out: { line: number; receiver: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "destroy" &&
      isGpuResource(checker.getTypeAtLocation(node.expression.expression))
    ) {
      out.push({
        line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        receiver: node.expression.expression.getText(file),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}
