import { Cartesian3 } from "@cesium/core";
import { Resource, ModelSymbolizer } from "../../index.js";

describe("Scene/ModelSymbolizer", () => {
  it("has default values", function () {
    const symbolizer = new ModelSymbolizer({ url: "${model}" });

    expect(symbolizer.url).toBe("${model}");
    expect(symbolizer.scale).toBe(1.0);
    expect(symbolizer.size).toBeUndefined();
    expect(symbolizer.sizeUnits).toBe("meters");
    expect(symbolizer.heading).toBe(0.0);
    expect(symbolizer.pitch).toBe(0.0);
    expect(symbolizer.roll).toBe(0.0);
    expect(symbolizer.forward).toBeUndefined();
    expect(symbolizer.offset).toEqual(Cartesian3.ZERO);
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

  it("evaluates forward and offset expressions to vectors", function () {
    const symbolizer = new ModelSymbolizer({
      url: "${model}",
      forward: "vec3(${dx}, ${dy}, 0.0)",
      offset: "vec3(0.0, 0.0, ${height})",
    });
    const point = {
      pickObject: {
        getPropertyInherited: (name) =>
          ({ dx: 1.0, dy: 2.0, height: 3.0 })[name],
      },
    };

    const options = symbolizer._primitiveOptions;
    expect(options.forward(point)).toEqual(new Cartesian3(1.0, 2.0, 0.0));
    expect(options.offset(point)).toEqual(new Cartesian3(0.0, 0.0, 3.0));
  });

  it("throws for size units other than meters", function () {
    expect(
      () => new ModelSymbolizer({ url: "${model}", sizeUnits: "pixels" }),
    ).toThrowDeveloperError();
  });

  it("throws for an invalid expression", function () {
    expect(() => new ModelSymbolizer({ url: "${model" })).toThrowError();
  });
});
