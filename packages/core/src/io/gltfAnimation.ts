/**
 * glTF animations, read for a placement's parts (CS-1563): each channel that
 * moves a node's translation, rotation or scale, with its keyframes. Morph
 * target weights and `KHR_animation_pointer` are CS-278's, and are skipped
 * with a warning. Messages name an animation and a channel by index: names
 * are the file's text.
 */
import type {
  GltfAnimation,
  GltfAnimationChannel,
  GltfAnimationPath,
  GltfNode,
} from "./gltfTypes.ts";

/* eslint-disable @typescript-eslint/no-explicit-any -- glTF JSON */
type Json = any;

/** What `readAccessor` gives: an accessor's elements as float32. */
type ReadAccessor = (index: number) => {
  data: Float32Array;
  components: number;
  count: number;
};

const COMPONENTS: Record<GltfAnimationPath, number> = {
  translation: 3,
  rotation: 4,
  scale: 3,
};

const INTERPOLATIONS = new Set(["LINEAR", "STEP", "CUBICSPLINE"]);

/**
 * A node's translation, rotation (x y z w) and scale, as 10 numbers, from
 * the file's TRS properties (their defaults where absent).
 */
export function nodeTrs(node: Json): Float64Array {
  const t = node.translation ?? [0, 0, 0];
  const r = node.rotation ?? [0, 0, 0, 1];
  const s = node.scale ?? [1, 1, 1];
  return Float64Array.of(
    t[0],
    t[1],
    t[2],
    r[0],
    r[1],
    r[2],
    r[3],
    s[0],
    s[1],
    s[2],
  );
}

/**
 * The file's animations, keeping the channels that move a reached node's
 * TRS. An animation left with no channel is kept, so indices match the
 * file's `animations`.
 */
export function readAnimations(
  json: Json,
  nodes: readonly (GltfNode | undefined)[],
  readAccessor: ReadAccessor,
  warnings: string[],
): GltfAnimation[] {
  const list: Json[] = Array.isArray(json.animations) ? json.animations : [];
  const accessors = Array.isArray(json.accessors) ? json.accessors.length : 0;
  const warned = new Set<string>();
  const warn = (message: string) => {
    if (!warned.has(message)) {
      warned.add(message);
      warnings.push(message);
    }
  };
  return list.map((animation: Json, a: number): GltfAnimation => {
    const samplers: Json[] = Array.isArray(animation?.samplers)
      ? animation.samplers
      : [];
    const channels: GltfAnimationChannel[] = [];
    // Each sampler's accessors read once, however many channels share it.
    const read = new Map<
      number,
      { times: Float32Array; values: Float32Array }
    >();
    let duration = 0;
    const entries: Json[] = Array.isArray(animation?.channels)
      ? animation.channels
      : [];
    entries.forEach((channel: Json, c: number) => {
      const target = channel?.target;
      const path: unknown = target?.path;
      if (path === "weights") {
        warn(
          "glTF: animation channels on morph target weights aren't played yet; skipped",
        );
        return;
      }
      if (path === "pointer") {
        warn("glTF: KHR_animation_pointer channels aren't played yet; skipped");
        return;
      }
      if (path !== "translation" && path !== "rotation" && path !== "scale") {
        warn(
          `glTF: animations[${a}].channels[${c}] has an unknown target path; skipped`,
        );
        return;
      }
      const node = target.node;
      if (!Number.isInteger(node) || nodes[node] === undefined) {
        // Not a node of the scene shown: nothing of it is drawn.
        return;
      }
      if (nodes[node]!.trs === undefined) {
        warn(
          `glTF: animations[${a}].channels[${c}] targets a node with a matrix; skipped`,
        );
        return;
      }
      const s = channel.sampler;
      const sampler = Number.isInteger(s) ? samplers[s] : undefined;
      const interpolation = sampler?.interpolation ?? "LINEAR";
      if (
        sampler === undefined ||
        !INTERPOLATIONS.has(interpolation) ||
        !validIndex(sampler.input, accessors) ||
        !validIndex(sampler.output, accessors)
      ) {
        warn(
          `glTF: animations[${a}].channels[${c}] has no valid sampler; skipped`,
        );
        return;
      }
      let keys = read.get(s);
      if (!keys) {
        const input = readAccessor(sampler.input);
        const output = readAccessor(sampler.output);
        keys = { times: input.data, values: output.data };
        if (input.components !== 1) {
          keys = { times: new Float32Array(0), values: keys.values };
        }
        read.set(s, keys);
      }
      const { times, values } = keys;
      const width =
        COMPONENTS[path] * (interpolation === "CUBICSPLINE" ? 3 : 1);
      if (
        times.length === 0 ||
        values.length !== times.length * width ||
        !ascending(times)
      ) {
        warn(
          `glTF: animations[${a}].channels[${c}] has keys that don't fit its target; skipped`,
        );
        return;
      }
      duration = Math.max(duration, times[times.length - 1]!);
      channels.push({ node, path, interpolation, times, values });
    });
    return {
      ...(typeof animation?.name === "string" ? { name: animation.name } : {}),
      channels,
      duration,
    };
  });
}

function validIndex(index: unknown, length: number): index is number {
  return (
    Number.isInteger(index) &&
    (index as number) >= 0 &&
    (index as number) < length
  );
}

/** Finite and never decreasing: what the sampling's search needs. */
function ascending(times: Float32Array): boolean {
  for (let i = 0; i < times.length; i++) {
    const t = times[i]!;
    if (!Number.isFinite(t) || (i > 0 && t < times[i - 1]!)) {
      return false;
    }
  }
  return true;
}
