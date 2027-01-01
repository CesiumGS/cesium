import { GpuResourceLoader } from "../../index.js";

describe("Scene/GpuResourceLoader", function () {
  it("cacheKey throws", function () {
    const loader = new GpuResourceLoader();
    expect(function () {
      return loader.cacheKey;
    }).toThrowDeveloperError();
  });

  it("process throws", function () {
    const loader = new GpuResourceLoader();
    expect(function () {
      return loader.process({});
    }).toThrowDeveloperError();
  });

  it("destroys", function () {
    const loader = new GpuResourceLoader();
    const unload = spyOn(loader, "unload").and.callThrough();

    expect(loader.isDestroyed()).toBe(false);
    loader.destroy();

    expect(unload).toHaveBeenCalled();
    expect(loader.isDestroyed()).toBe(true);
  });
});
