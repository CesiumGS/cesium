// A kind from outside the engine (test/gltfSource.test.ts, CS-556): it names
// the engine's glTF decoder's job type for a decoder of its own, and keeps
// its host, so a test can try the model sink through it.
import type {
  ContentSource,
  SourceHost,
  SourceKind,
} from "../../../packages/core/src/source/types.ts";
import { READ_ONLY } from "../../../packages/core/src/source/editing.ts";

export class OutsideSource implements ContentSource {
  readonly kind = "outside-model";
  readonly capabilities = {
    selection: "whole",
    outputs: ["meshes"],
    settles: true,
    pushes: false,
    write: READ_ONLY,
  } as const;
  readonly ready = Promise.resolve();
  readonly credits = [];

  constructor(readonly host: SourceHost) {}

  update(): void {}

  destroy(): void {}
}

const kind: SourceKind = {
  id: "outside-model",
  accepts: (asset) => asset.url.pathname.endsWith(".outside"),
  open: (_asset, host) => new OutsideSource(host),
  decoders: [{ type: "gltf:file", module: "https://vendor.test/decoder.js" }],
};
export default kind;
