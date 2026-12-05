// CS-1782: the Lab's `parity` scene, 2.0's half only, in a form any host
// runs: no DOM, no 1.x, no ImageData. It builds the same worlds and cameras
// as parity/main.ts (copied here, since that page keeps them private) and
// renders each camera and color variant to an `OffscreenTarget`, returning
// the RGBA8 pixels. The browser, Electron, Node on Dawn and Deno on wgpu each
// run it, and `compareHosts` sets two hosts' images side by side with FLIP
// and exact pixel counts. The engine module is passed in, so each host loads
// it its own way.

import type * as Core from "../../packages/core/src/index.ts";
import type { World } from "../../packages/core/src/index.ts";
import { flip } from "../../parity/flip.ts";
import { center, parityScene, type Rgb } from "../../parity/scene.ts";

export const WIDTH = 480;
export const HEIGHT = 270;
const NEAR = 1.0;
const deg = Math.PI / 180;

/** One rendered image: a camera and a color variant, RGBA8. */
export interface HostImage {
  camera: string;
  variant: string;
  rgba: Uint8Array;
}

type ColorTransfer = (c: number) => number;
const srgbToLinear: ColorTransfer = (c) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
/** 1.x `czm_gammaCorrect` under HDR. */
const gamma22: ColorTransfer = (c) => c ** 2.2;

/** Renders the parity scene's 2.0 images (parity/main.ts's `setup`). */
export async function renderParity2(core: typeof Core): Promise<HostImage[]> {
  const { Camera, Ellipsoid, Engine, OffscreenTarget, mat4, vec3 } = core;
  const ellipsoid = Ellipsoid.WGS84;
  const scene = parityScene();

  const populate = (world: World, toLinear: ColorTransfer): void => {
    const linear = (c: Rgb) =>
      [toLinear(c[0]), toLinear(c[1]), toLinear(c[2]), 1] as const;
    const g = scene.ground;
    const patch = core.createSurfacePatch(
      ellipsoid,
      g.west,
      g.south,
      g.east,
      g.north,
      g.segments,
    );
    world.addDraw({
      mesh: world.addMesh(patch),
      origin: patch.origin,
      model: mat4.mat4(),
      radius: patch.radius,
      color: linear(g.color),
      unlit: true,
      name: "ground",
    });
    const box = world.addMesh(core.createBox());
    const local = mat4.mat4();
    for (const b of scene.boxes) {
      const origin = ellipsoid.cartographicToCartesian(
        { longitude: b.longitude, latitude: b.latitude, height: 0 },
        vec3.vec3(),
      );
      const enu = core.eastNorthUpToFixedFrame(origin, ellipsoid, mat4.mat4());
      mat4.setTranslation(enu, vec3.vec3());
      mat4.fromScale(local, b.width, b.depth, b.height);
      local[14] = b.height / 2;
      world.addDraw({
        mesh: box,
        origin,
        model: mat4.multiply(mat4.mat4(), enu, local),
        radius: Math.hypot(b.width, b.depth, b.height),
        color: linear(b.color),
        unlit: true,
      });
    }
  };

  const target = ellipsoid.cartographicToCartesian(
    { ...center, height: 0 },
    vec3.vec3(),
  );
  const shots: Array<[string, number, number, number]> = [
    ["oblique", 30, -30, 900],
    ["top-down", 0, -89.9, 1500],
    ["grazing", 200, -8, 650],
    ["far", 60, -45, 20000],
  ];

  const engine = await Engine.create();
  try {
    // 1.x's lighting has no units: compare in the same terms.
    engine.environment.setSky(core.UNITLESS_SKY);
    const srgbWorld = engine.createWorld();
    populate(srgbWorld, srgbToLinear);
    const legacyColorWorld = engine.createWorld();
    populate(legacyColorWorld, gamma22);
    const offscreen = new OffscreenTarget(WIDTH, HEIGHT);
    const view = engine.addView({
      target: offscreen,
      world: srgbWorld,
      clearColor: [0, 0, 0],
      observer: { exposure: core.UNITLESS_EXPOSURE },
      background: "color",
      lighting: {
        sunIlluminance: core.UNITLESS_SUN_ILLUMINANCE,
        environment: "procedural",
      },
    });
    view.camera.near = NEAR;
    const variants = [
      { name: "2.0 sRGB curves", world: srgbWorld, encoding: "srgb" as const },
      {
        name: "2.0 gamma 2.2 (1.x color)",
        world: legacyColorWorld,
        encoding: "gamma2.2" as const,
      },
    ];
    const images: HostImage[] = [];
    for (const [name, heading, pitch, range] of shots) {
      const camera = new Camera();
      camera.lookAt(target, heading * deg, pitch * deg, range);
      for (const variant of variants) {
        view.world = variant.world;
        view.outputEncoding = variant.encoding;
        vec3.copy(view.camera.position, camera.position);
        vec3.copy(view.camera.direction, camera.direction);
        vec3.copy(view.camera.up, camera.up);
        vec3.cross(view.camera.right, view.camera.direction, view.camera.up);
        view.camera.fov = camera.fov;
        engine.renderFrame();
        const rgba = await offscreen.read();
        images.push({
          camera: name,
          variant: variant.name,
          rgba: new Uint8Array(rgba),
        });
      }
    }
    // The GPU timer's readbacks map after their tick's work: let it finish
    // before the engine goes (README.md, "A destroy race").
    await engine.gpu.device.queue.onSubmittedWorkDone();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return images;
  } finally {
    engine.destroy();
  }
}

/** Two hosts' images of one camera and variant, compared. */
export interface HostComparison {
  camera: string;
  variant: string;
  /** Pixels whose RGBA differ at all, of WIDTH × HEIGHT. */
  pixelsDiffering: number;
  /** The largest difference in one 8-bit channel. */
  maxChannelDelta: number;
  flipMean: number;
  flipP95: number;
}

/** Sets host `a`'s images beside host `b`'s, camera by camera. */
export function compareHosts(a: HostImage[], b: HostImage[]): HostComparison[] {
  if (a.length !== b.length) {
    throw new Error(`the hosts have ${a.length} and ${b.length} images`);
  }
  return a.map((x) => {
    const y = b.find((i) => i.camera === x.camera && i.variant === x.variant);
    if (!y) {
      throw new Error(`no ${x.camera} / ${x.variant} in the other host`);
    }
    const bytes = WIDTH * HEIGHT * 4;
    if (x.rgba.length !== bytes || y.rgba.length !== bytes) {
      throw new Error(
        `${x.camera} / ${x.variant}: expected ${bytes} bytes, got ${x.rgba.length} and ${y.rgba.length}`,
      );
    }
    let pixelsDiffering = 0;
    let maxChannelDelta = 0;
    for (let p = 0; p < WIDTH * HEIGHT; p++) {
      let differs = false;
      for (let c = 0; c < 4; c++) {
        const d = Math.abs(x.rgba[p * 4 + c]! - y.rgba[p * 4 + c]!);
        if (d > 0) {
          differs = true;
          maxChannelDelta = Math.max(maxChannelDelta, d);
        }
      }
      if (differs) {
        pixelsDiffering++;
      }
    }
    const f = flip(
      new Uint8ClampedArray(x.rgba),
      new Uint8ClampedArray(y.rgba),
      WIDTH,
      HEIGHT,
    );
    return {
      camera: x.camera,
      variant: x.variant,
      pixelsDiffering,
      maxChannelDelta,
      flipMean: f.mean,
      flipP95: f.p95,
    };
  });
}

/** RGBA8 to base64 and back, to carry images out of a page as text. */
export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}
