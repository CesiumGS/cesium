import { BoundingRegion, Rectangle } from "../index.js";

describe("Core/BoundingRegion", function () {
  const rectangle = new Rectangle(-0.2, 0.3, -0.1, 0.4);

  it("default constructing produces expected values", function () {
    const region = new BoundingRegion();
    expect(region.rectangle).toEqual(new Rectangle());
    expect(region.minimumHeight).toEqual(0.0);
    expect(region.maximumHeight).toEqual(0.0);
  });

  it("constructor sets expected values", function () {
    const region = new BoundingRegion(rectangle, -10.0, 20.0);
    expect(region.rectangle).toEqual(rectangle);
    expect(region.minimumHeight).toEqual(-10.0);
    expect(region.maximumHeight).toEqual(20.0);
  });

  it("constructor copies the rectangle", function () {
    const region = new BoundingRegion(rectangle, -10.0, 20.0);
    expect(region.rectangle).not.toBe(rectangle);
  });

  it("clone without a result parameter", function () {
    const region = new BoundingRegion(rectangle, -10.0, 20.0);
    const result = region.clone();
    expect(region).not.toBe(result);
    expect(region.rectangle).not.toBe(result.rectangle);
    expect(region).toEqual(result);
  });

  it("clone with a result parameter", function () {
    const region = new BoundingRegion(rectangle, -10.0, 20.0);
    const result = new BoundingRegion();
    const resultRectangle = result.rectangle;
    const returnedResult = region.clone(result);
    expect(result).not.toBe(region);
    expect(result).toBe(returnedResult);
    expect(result.rectangle).toBe(resultRectangle);
    expect(result).toEqual(region);
  });

  it('clone works with "this" result parameter', function () {
    const region = new BoundingRegion(rectangle, -10.0, 20.0);
    const returnedResult = region.clone(region);
    expect(region).toBe(returnedResult);
    expect(region.rectangle).toEqual(rectangle);
    expect(region.minimumHeight).toEqual(-10.0);
    expect(region.maximumHeight).toEqual(20.0);
  });

  it("clone clones undefined", function () {
    expect(BoundingRegion.clone(undefined)).toBe(undefined);
  });

  it("equals", function () {
    const region = new BoundingRegion(rectangle, -10.0, 20.0);
    expect(region.equals(new BoundingRegion(rectangle, -10.0, 20.0))).toEqual(
      true,
    );
    expect(
      region.equals(
        new BoundingRegion(new Rectangle(-0.2, 0.3, -0.1, 0.5), -10.0, 20.0),
      ),
    ).toEqual(false);
    expect(region.equals(new BoundingRegion(rectangle, -5.0, 20.0))).toEqual(
      false,
    );
    expect(region.equals(new BoundingRegion(rectangle, -10.0, 25.0))).toEqual(
      false,
    );
    expect(region.equals(undefined)).toEqual(false);
  });

  it("equals with both undefined", function () {
    expect(BoundingRegion.equals(undefined, undefined)).toEqual(true);
  });
});
