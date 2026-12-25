import { Clock, ClockRange, JulianDate } from "@cesium/core";
import { Timeline } from "../../index.js";

describe("Widgets/Timeline/Timeline", function () {
  let container;
  beforeEach(function () {
    container = document.createElement("span");
    container.id = "container";
    container.style.width = "1px";
    container.style.height = "1px";
    document.body.appendChild(container);
  });

  afterEach(function () {
    document.body.removeChild(container);
  });

  it("sanity check", function () {
    const timeline = new Timeline(container, new Clock());
    timeline.resize();
    expect(timeline.isDestroyed()).toEqual(false);
    timeline.destroy();
    expect(timeline.isDestroyed()).toEqual(true);
  });

  describe("limits", function () {
    const yearInSeconds = 31556952;
    let timeline;

    function createTimeline(startTime) {
      container.style.display = "block";
      container.style.width = "800px";
      container.style.height = "30px";
      timeline = new Timeline(
        container,
        new Clock({
          startTime: JulianDate.fromIso8601(startTime),
          currentTime: JulianDate.fromIso8601(startTime),
        }),
      );
    }

    function getYear(time) {
      return JulianDate.toGregorianDate(time).year;
    }

    afterEach(function () {
      timeline.destroy();
    });

    function zoomsOutAndBackIn(startTime) {
      createTimeline(startTime);
      for (let i = 0; i < 100; ++i) {
        timeline.zoomFrom(1.25);
      }
      const start = timeline._startJulian;
      const end = timeline._endJulian;
      expect(getYear(start)).toBeGreaterThanOrEqual(1);
      expect(
        getYear(JulianDate.addSeconds(end, -1, new JulianDate())),
      ).toBeLessThanOrEqual(9999);
      expect(JulianDate.secondsDifference(end, start)).toBeGreaterThan(
        999 * yearInSeconds,
      );

      timeline.zoomFrom(0.5);
      expect(timeline._timeBarSecondsSpan).toBeLessThan(501 * yearInSeconds);
    }

    it("zooms out and back in from the present", function () {
      zoomsOutAndBackIn("2026-06-01T00:00:00Z");
    });

    it("zooms out and back in from the first supported years", function () {
      zoomsOutAndBackIn("0002-06-01T00:00:00Z");
    });

    it("zooms out and back in from the last supported years", function () {
      zoomsOutAndBackIn("9998-06-01T00:00:00Z");
    });

    it("stays centered when zooming out at the maximum span", function () {
      createTimeline("2026-06-01T00:00:00Z");
      for (let i = 0; i < 100; ++i) {
        timeline.zoomFrom(1.25);
      }
      expect(getYear(timeline._startJulian)).toBe(1526);
      expect(getYear(timeline._endJulian)).toBe(2526);
    });

    it("stays in place when pinching at the maximum span", function () {
      createTimeline("2026-06-01T00:00:00Z");
      for (let i = 0; i < 100; ++i) {
        timeline.zoomFrom(1.25);
      }
      const touchEvent = (...positions) => ({
        touches: positions.map((clientX) => ({ clientX })),
        preventDefault: () => {},
      });
      timeline._onTouchStart(touchEvent(200, 600));
      timeline._onTouchMove(touchEvent(350, 450));
      expect(getYear(timeline._startJulian)).toBe(1526);
      expect(getYear(timeline._endJulian)).toBe(2526);
    });

    it("stays in the clock range when the clock is not unbounded", function () {
      createTimeline("2026-06-01T00:00:00Z");
      const { startTime, stopTime } = timeline._clock;
      timeline._clock.clockRange = ClockRange.CLAMPED;
      const addHours = (time, hours) =>
        JulianDate.addHours(time, hours, new JulianDate());

      timeline.zoomFrom(2);
      expect(timeline._startJulian).toEqual(startTime);
      expect(timeline._endJulian).toEqual(stopTime);

      timeline.zoomTo(addHours(startTime, -6), addHours(startTime, 6));
      expect(timeline._startJulian).toEqual(startTime);
      expect(timeline._endJulian).toEqual(addHours(startTime, 12));

      timeline.zoomTo(addHours(stopTime, -6), addHours(stopTime, 6));
      expect(timeline._startJulian).toEqual(addHours(stopTime, -12));
      expect(timeline._endJulian).toEqual(stopTime);
    });

    it("keeps its span when panning past the supported years", function () {
      createTimeline("2026-06-01T00:00:00Z");
      const day = 86400;
      const pan = function (years) {
        timeline.zoomTo(
          JulianDate.addSeconds(
            timeline._startJulian,
            years * yearInSeconds,
            new JulianDate(),
          ),
          JulianDate.addSeconds(
            timeline._endJulian,
            years * yearInSeconds,
            new JulianDate(),
          ),
        );
      };

      pan(-3000);
      expect(JulianDate.toIso8601(timeline._startJulian)).toBe(
        "0001-01-01T00:00:00Z",
      );
      expect(timeline._timeBarSecondsSpan).toBeCloseTo(day, 3);

      pan(20000);
      expect(
        JulianDate.toIso8601(
          JulianDate.addSeconds(
            timeline._startJulian,
            day / 2,
            new JulianDate(),
          ),
        ),
      ).toBe("9999-12-31T12:00:00Z");
      expect(timeline._timeBarSecondsSpan).toBeCloseTo(day, 3);
    });
  });
});
