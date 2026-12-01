// handbook/generated/ is git-ignored and built on demand (scripts/handbookData.mjs),
// so a fresh clone's type check has no data.json to resolve. This declares the
// import by name (the root tsconfig includes this file), typed as unknown: data.ts casts it to HandbookData, and the
// type check never runs the generator. Where the file exists, TypeScript
// resolves it and this declaration isn't used.
declare module "*/generated/data.json" {
  const value: unknown;
  export default value;
}
