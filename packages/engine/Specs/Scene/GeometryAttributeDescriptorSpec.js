import { AttributeType, ComponentDatatype } from "@cesium/core";
import {
  GeometryAttributeDescriptor,
  GeometryAttributeDomain,
} from "../../index.js";

describe("Scene/GeometryAttributeDescriptor", function () {
  it("stores the name and type", function () {
    const descriptor = new GeometryAttributeDescriptor({
      name: "TEXCOORD_1",
      type: AttributeType.VEC2,
    });
    expect(descriptor.name).toBe("TEXCOORD_1");
    expect(descriptor.type).toBe(AttributeType.VEC2);
  });

  it("defaults to the vertex domain and no component datatype", function () {
    const descriptor = new GeometryAttributeDescriptor({
      name: "POSITION",
      type: AttributeType.VEC3,
    });
    expect(descriptor.domain).toBe(GeometryAttributeDomain.VERTEX);
    expect(descriptor.componentDatatype).toBeUndefined();
  });

  it("stores the domain and component datatype", function () {
    const descriptor = new GeometryAttributeDescriptor({
      name: "_TEMPERATURE",
      type: AttributeType.SCALAR,
      domain: GeometryAttributeDomain.CORNER,
      componentDatatype: ComponentDatatype.UNSIGNED_SHORT,
    });
    expect(descriptor.domain).toBe(GeometryAttributeDomain.CORNER);
    expect(descriptor.componentDatatype).toBe(ComponentDatatype.UNSIGNED_SHORT);
  });

  it("derives the component count from the type", function () {
    const counts = {
      [AttributeType.SCALAR]: 1,
      [AttributeType.VEC2]: 2,
      [AttributeType.VEC3]: 3,
      [AttributeType.VEC4]: 4,
      [AttributeType.MAT2]: 4,
      [AttributeType.MAT3]: 9,
      [AttributeType.MAT4]: 16,
    };

    for (const [type, componentCount] of Object.entries(counts)) {
      const descriptor = new GeometryAttributeDescriptor({
        name: "_CUSTOM",
        type,
      });
      expect(descriptor.componentCount).withContext(type).toBe(componentCount);
    }
  });

  it("equals compares names", function () {
    const texCoord0 = new GeometryAttributeDescriptor({
      name: "TEXCOORD_0",
      type: AttributeType.VEC2,
    });
    expect(
      texCoord0.equals(
        new GeometryAttributeDescriptor({
          name: "TEXCOORD_0",
          type: AttributeType.VEC2,
        }),
      ),
    ).toBe(true);
    expect(
      texCoord0.equals(
        new GeometryAttributeDescriptor({
          name: "TEXCOORD_1",
          type: AttributeType.VEC2,
        }),
      ),
    ).toBe(false);
    expect(texCoord0.equals(texCoord0)).toBe(true);
    expect(texCoord0.equals(undefined)).toBe(false);
  });

  it("equals ignores the type", function () {
    const scalar = new GeometryAttributeDescriptor({
      name: "_TEMPERATURE",
      type: AttributeType.SCALAR,
    });
    const vector = new GeometryAttributeDescriptor({
      name: "_TEMPERATURE",
      type: AttributeType.VEC3,
    });
    expect(scalar.equals(vector)).toBe(true);
  });

  it("equals ignores the domain and component datatype", function () {
    const vertexFloat = new GeometryAttributeDescriptor({
      name: "_TEMPERATURE",
      type: AttributeType.SCALAR,
      componentDatatype: ComponentDatatype.FLOAT,
    });
    const cornerShort = new GeometryAttributeDescriptor({
      name: "_TEMPERATURE",
      type: AttributeType.SCALAR,
      domain: GeometryAttributeDomain.CORNER,
      componentDatatype: ComponentDatatype.SHORT,
    });
    expect(vertexFloat.equals(cornerShort)).toBe(true);
  });

  it("throws without options", function () {
    expect(function () {
      return new GeometryAttributeDescriptor();
    }).toThrowDeveloperError();
  });

  it("throws without a name", function () {
    expect(function () {
      return new GeometryAttributeDescriptor({ type: AttributeType.VEC3 });
    }).toThrowDeveloperError();
  });

  it("throws without a type", function () {
    expect(function () {
      return new GeometryAttributeDescriptor({ name: "POSITION" });
    }).toThrowDeveloperError();
  });

  it("throws if the domain is invalid", function () {
    expect(function () {
      return new GeometryAttributeDescriptor({
        name: "POSITION",
        type: AttributeType.VEC3,
        domain: "INVALID",
      });
    }).toThrowDeveloperError();
  });

  it("throws if the component datatype is invalid", function () {
    expect(function () {
      return new GeometryAttributeDescriptor({
        name: "POSITION",
        type: AttributeType.VEC3,
        componentDatatype: 0,
      });
    }).toThrowDeveloperError();
  });
});
