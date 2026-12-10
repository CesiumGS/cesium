import { Resource, ModelSymbolizer } from "../../index.js";

describe("Scene/ModelSymbolizer", () => {
  it("has default values", function () {
    const symbolizer = new ModelSymbolizer({ url: "${model}" });

    expect(symbolizer.url).toBe("${model}");
    expect(symbolizer.scale).toBe(1.0);
    expect(symbolizer.heading).toBe(0.0);
  });

  it("keeps values and expressions", function () {
    const url = new Resource({ url: "tree.glb" });
    const symbolizer = new ModelSymbolizer({
      url,
      scale: "${size}",
      heading: 1.0,
    });

    expect(symbolizer.url).toBe(url);
    expect(symbolizer.scale).toBe("${size}");
    expect(symbolizer.heading).toBe(1.0);
  });

  it("throws for an invalid expression", function () {
    expect(() => new ModelSymbolizer({ url: "${model" })).toThrowError();
  });
});
