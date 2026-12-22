// JSDoc documents `export class Foo` as a member of itself, and leaves params
// undefined on an `export function Foo` with no @param tags. tsd-jsdoc then
// drops the class or the function's constructor, and the docs list the class
// inside itself. Correct both, so exported declarations are documented like
// unexported ones.

exports.handlers = {
  parseComplete: function (e) {
    for (const doclet of e.doclets) {
      if (doclet.memberof && doclet.memberof === doclet.longname) {
        delete doclet.memberof;
        doclet.scope = "global";
      }

      const code = doclet.meta?.code;
      if (
        !doclet.params &&
        code?.node?.type === "ExportNamedDeclaration" &&
        code.type === "FunctionDeclaration"
      ) {
        // An explicit empty params array means "this function has zero
        // parameters". Leaving params undefined can make tsd-jsdoc treat the
        // signature as unknown/malformed and drop the exported declaration.
        doclet.params = [];
      }
    }
  },
};
