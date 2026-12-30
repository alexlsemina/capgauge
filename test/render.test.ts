import { describe, expect, it } from "vitest";
import { needleReading } from "../widget/render.js";

describe("needleReading", () => {
  it("reads the needle from 0% (NO CAP end) through 50% to 100% (CAP end)", () => {
    expect(needleReading(-1)).toBe(0);
    expect(needleReading(0)).toBe(50);
    expect(needleReading(0.5)).toBe(75);
    expect(needleReading(1)).toBe(100);
  });
  it("stays within 0-100 when the needle overshoots", () => {
    expect(needleReading(1.08)).toBe(100);
    expect(needleReading(-1.08)).toBe(0);
  });
});
