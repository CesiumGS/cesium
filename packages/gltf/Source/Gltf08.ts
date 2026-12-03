import type { Gltf1 } from "../SchemaTypes/index.js";

/**
 * The glTF 0.8 properties that gltf08to1 reads. There is no schema for glTF 0.8.
 *
 * @internal
 */
export interface Gltf08 extends Omit<
  Gltf1,
  "asset" | "materials" | "meshes" | "nodes" | "techniques"
> {
  version?: string | number;
  asset?: Gltf08.Asset;
  allExtensions?: string[];
  lights?: unknown;
  materials?: Record<string, Gltf08.Material>;
  meshes?: Record<string, Gltf08.Mesh>;
  nodes?: Record<string, Gltf08.Node>;
  techniques?: Record<string, Gltf08.Technique>;
}

/**
 * @internal
 */
export namespace Gltf08 {
  export interface Asset extends Omit<Gltf1.Asset, "profile" | "version"> {
    profile?: string;
    version?: string;
  }

  export interface Material extends Gltf1.Material {
    instanceTechnique?: Pick<Gltf1.Material, "technique" | "values">;
  }

  export interface Mesh extends Omit<Gltf1.Mesh, "primitives"> {
    primitives?: Gltf08.Mesh.Primitive[];
  }

  export namespace Mesh {
    export interface Primitive extends Gltf1.Mesh.Primitive {
      primitive?: Gltf1.Mesh.Primitive["mode"];
    }
  }

  export interface Node extends Gltf1.Node {
    /**
     * An axis-angle rotation: the axis, then the angle in radians.
     */
    rotation?: [number, number, number, number];
    instanceSkin?: Pick<Gltf1.Node, "skeletons" | "skin" | "meshes">;
  }

  export interface Technique extends Omit<Gltf1.Technique, "program"> {
    pass?: string;
    passes?: Record<string, Gltf08.Technique.Pass>;
  }

  export namespace Technique {
    export interface Pass {
      instanceProgram: {
        program: string;
        uniforms?: Gltf1.Technique["uniforms"];
      };
      states?: Gltf1.Technique["states"];
    }
  }
}
