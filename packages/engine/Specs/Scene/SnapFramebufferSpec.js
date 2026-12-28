import { SnapFramebuffer } from "../../index.js";

describe("Scene/SnapFramebuffer", function () {
  // A framebuffer whose context returns `read` and resolves pick ID n to "object n".
  function createFramebuffer(read) {
    const framebuffer = Object.create(SnapFramebuffer.prototype);
    framebuffer._fb = {};
    framebuffer._context = {
      readPixels: jasmine.createSpy("readPixels").and.returnValue(read),
      getObjectByPickColor: (id) => (id > 0 ? `object ${id}` : undefined),
    };
    return framebuffer;
  }

  // Pixels of a readback, bottom row first, with the given pick IDs.
  function pixelsWithIds(ids) {
    const pixels = new Float32Array(ids.length * 4);
    ids.forEach((id, i) => (pixels[i * 4] = id));
    return pixels;
  }

  function hitsById(hits) {
    return Object.fromEntries(hits.map((hit) => [hit.object, [hit.x, hit.y]]));
  }

  it("reads a region inside the drawing buffer as is", function () {
    const framebuffer = createFramebuffer(
      pixelsWithIds([1, 0, 0, 0, 2, 0, 0, 0, 3]),
    );
    const hits = framebuffer.end({ x: 10, y: 20, width: 3, height: 3 });

    expect(framebuffer._context.readPixels.calls.argsFor(0)[0]).toEqual(
      jasmine.objectContaining({ x: 10, y: 20, width: 3, height: 3 }),
    );
    expect(hitsById(hits)).toEqual({
      "object 1": [-1, 1],
      "object 2": [0, 0],
      "object 3": [1, -1],
    });
  });

  it("keeps offsets relative to the center when the region crosses the left and bottom edges", function () {
    const framebuffer = createFramebuffer(pixelsWithIds([1, 2, 3, 4]));
    const hits = framebuffer.end({ x: -1, y: -1, width: 3, height: 3 });

    expect(framebuffer._context.readPixels.calls.argsFor(0)[0]).toEqual(
      jasmine.objectContaining({ x: 0, y: 0, width: 2, height: 2 }),
    );
    expect(hitsById(hits)).toEqual({
      "object 1": [0, 0],
      "object 2": [1, 0],
      "object 3": [0, -1],
      "object 4": [1, -1],
    });
  });

  it("returns no hits without reading when the region is outside the drawing buffer", function () {
    const framebuffer = createFramebuffer(undefined);
    expect(framebuffer.end({ x: -5, y: 0, width: 3, height: 3 })).toEqual([]);
    expect(framebuffer._context.readPixels).not.toHaveBeenCalled();
  });
});
