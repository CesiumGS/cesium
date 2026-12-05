// CS-1782: does Deno's window surface exist, and does it draw one cleared
// tick? macOS only. It opens one AppKit window through Deno's FFI (the
// system's own libobjc and AppKit, no windowing library), makes a
// `Deno.UnsafeWindowSurface` over its content view, clears it once with a
// render pass, reads the cleared texture back, presents it, and closes.
// A probe, not the engine: the engine's presentation target over a surface
// is CS-1877's.
//
//   deno run -A --unstable-webgpu spikes/native-webgpu/denoWindow.mjs [--plain-view]

/* global Deno */

const WIDTH = 320;
const HEIGHT = 200;
// The clear color, and what an 8-bit read back should give (sRGB-free:
// the surface's format is a UNORM one).
const CLEAR = { r: 0.2, g: 0.4, b: 0.8, a: 1 };

const steps = [];
const step = (name, ok, detail) => {
  steps.push({ name, ok, ...(detail ? { detail } : {}) });
  // As it goes, so a crash in the runtime still shows how far it got.
  console.error(`step: ${name}: ${ok ? "ok" : "failed"}`);
};
const finish = () => {
  console.log(JSON.stringify({ runtime: `Deno ${Deno.version.deno}`, steps }, null, 2));
  Deno.exit(steps.every((s) => s.ok) ? 0 : 1);
};

step(
  "Deno.UnsafeWindowSurface exists",
  typeof Deno.UnsafeWindowSurface === "function",
);
if (Deno.build.os !== "darwin" || typeof Deno.UnsafeWindowSurface !== "function") {
  finish();
}

// --- An AppKit window through libobjc -----------------------------------
const objc = Deno.dlopen("/usr/lib/libobjc.A.dylib", {
  objc_getClass: { parameters: ["buffer"], result: "pointer" },
  sel_registerName: { parameters: ["buffer"], result: "pointer" },
  // objc_msgSend, once per call shape.
  send: { name: "objc_msgSend", parameters: ["pointer", "pointer"], result: "pointer" },
  sendI: {
    name: "objc_msgSend",
    parameters: ["pointer", "pointer", "i64"],
    result: "pointer",
  },
  sendB: {
    name: "objc_msgSend",
    parameters: ["pointer", "pointer", "bool"],
    result: "pointer",
  },
  sendP: {
    name: "objc_msgSend",
    parameters: ["pointer", "pointer", "pointer"],
    result: "pointer",
  },
  sendInit: {
    name: "objc_msgSend",
    // initWithContentRect:styleMask:backing:defer:
    parameters: [
      "pointer",
      "pointer",
      { struct: ["f64", "f64", "f64", "f64"] },
      "u64",
      "u64",
      "bool",
    ],
    result: "pointer",
  },
});
// Loading AppKit registers NSApplication and NSWindow.
Deno.dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", {});
const cstr = (s) => new TextEncoder().encode(`${s}\0`);
const cls = (name) => objc.symbols.objc_getClass(cstr(name));
const sel = (name) => objc.symbols.sel_registerName(cstr(name));

const app = objc.symbols.send(cls("NSApplication"), sel("sharedApplication"));
objc.symbols.sendI(app, sel("setActivationPolicy:"), 0n);
const rect = new Uint8Array(new Float64Array([100, 100, WIDTH, HEIGHT]).buffer);
const nsWindow = objc.symbols.sendInit(
  objc.symbols.send(cls("NSWindow"), sel("alloc")),
  sel("initWithContentRect:styleMask:backing:defer:"),
  rect,
  // titled, closable, miniaturizable, resizable; buffered backing.
  15n,
  2n,
  false,
);
objc.symbols.sendP(nsWindow, sel("makeKeyAndOrderFront:"), null);
const view = objc.symbols.send(nsWindow, sel("contentView"));
step("an AppKit window and its content view", nsWindow !== null && view !== null);
// Layer-backed, as a Metal view is (with --plain-view, left as AppKit made it).
if (!Deno.args.includes("--plain-view")) {
  objc.symbols.sendB(view, sel("setWantsLayer:"), true);
}

// --- The surface, one cleared tick, a read back ---------------------------
try {
  const adapter = await navigator.gpu.requestAdapter();
  const device = await adapter.requestDevice();
  device.lost.then((info) => {
    if (info.reason !== "destroyed") {
      step("device not lost", false, info.message);
    }
  });
  const surface = new Deno.UnsafeWindowSurface({
    system: "cocoa",
    // On macOS Deno takes the window as windowHandle and its NSView as
    // displayHandle ("ns_view is null" otherwise).
    windowHandle: nsWindow,
    displayHandle: view,
    width: WIDTH,
    height: HEIGHT,
  });
  const context = surface.getContext("webgpu");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({
    device,
    format,
    alphaMode: "opaque",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  step("a webgpu context over the window", true, `format ${format}`);

  const texture = context.getCurrentTexture();
  const bytesPerRow = Math.ceil((texture.width * 4) / 256) * 256;
  const readback = device.createBuffer({
    size: bytesPerRow * texture.height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder
    .beginRenderPass({
      colorAttachments: [
        { view: texture.createView(), clearValue: CLEAR, loadOp: "clear", storeOp: "store" },
      ],
    })
    .end();
  encoder.copyTextureToBuffer(
    { texture },
    { buffer: readback, bytesPerRow },
    { width: texture.width, height: texture.height },
  );
  device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ);
  const px = new Uint8Array(readback.getMappedRange().slice(0, 4));
  readback.unmap();
  // BGRA or RGBA, by the preferred format.
  const [r, g, b] = format.startsWith("bgra") ? [px[2], px[1], px[0]] : [px[0], px[1], px[2]];
  const want = [CLEAR.r, CLEAR.g, CLEAR.b].map((c) => Math.round(c * 255));
  const ok = [r, g, b].every((c, i) => Math.abs(c - want[i]) <= 1);
  step(
    "one cleared tick, read back",
    ok,
    `${texture.width}×${texture.height}, first pixel ${r},${g},${b} (want ${want.join(",")})`,
  );
  surface.present();
  step("present()", true);
  device.destroy();
} catch (error) {
  step("the surface", false, String(error).split("\n")[0]);
}
objc.symbols.send(nsWindow, sel("close"));
finish();
