import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  clampNonNegativeNumber,
  computePercentageAmount,
  getChartThemePalette,
} from "./investingHelpers.ts";

describe("clampNonNegativeNumber", () => {
  it("parses valid positive numeric strings and numbers", () => {
    assert.equal(clampNonNegativeNumber("5000"), 5000);
    assert.equal(clampNonNegativeNumber(" 42.75 "), 42.75);
    assert.equal(clampNonNegativeNumber(12.5), 12.5);
    assert.equal(clampNonNegativeNumber(0), 0);
    assert.equal(clampNonNegativeNumber(-0), 0);
  });

  it("clamps negative values to 0", () => {
    assert.equal(clampNonNegativeNumber("-5000"), 0);
    assert.equal(clampNonNegativeNumber(-12.5), 0);
  });

  it("returns 0 for empty, null, undefined, NaN, and non-finite inputs", () => {
    assert.equal(clampNonNegativeNumber(""), 0);
    assert.equal(clampNonNegativeNumber("   "), 0);
    assert.equal(clampNonNegativeNumber(null), 0);
    assert.equal(clampNonNegativeNumber(undefined), 0);
    assert.equal(clampNonNegativeNumber("NaN"), 0);
    assert.equal(clampNonNegativeNumber(Number.NaN), 0);
    assert.equal(clampNonNegativeNumber(Infinity), 0);
    assert.equal(clampNonNegativeNumber(-Infinity), 0);
    assert.equal(clampNonNegativeNumber("not-a-number"), 0);
  });
});

describe("computePercentageAmount", () => {
  it("computes fractional amounts and trims trailing decimal zeros", () => {
    assert.equal(computePercentageAmount(100, 0.25, 2), "25");
    assert.equal(computePercentageAmount(100, 0.5), "50");
    assert.equal(computePercentageAmount(20, 1, 2), "20");
    assert.equal(computePercentageAmount(200, 1, 0), "200");
    assert.equal(computePercentageAmount(100, 0.255, 2), "25.5");
  });

  it("floors rather than rounds so Max/100% never exceeds available balance", () => {
    assert.equal(computePercentageAmount(10.1234567, 1, 6), "10.123456");
    assert.equal(computePercentageAmount(1.999, 1, 2), "1.99");
  });

  it("handles IEEE-754 floating-point drift cleanly without under-flooring", () => {
    assert.equal(computePercentageAmount(1.15, 1, 2), "1.15");
    assert.equal(computePercentageAmount(100, 0.29, 2), "29");
    assert.equal(computePercentageAmount(19.99, 1, 2), "19.99");
  });

  it("returns empty string for zero, negative, nullish, or invalid inputs", () => {
    assert.equal(computePercentageAmount(0, 0.5), "");
    assert.equal(computePercentageAmount(null, 1), "");
    assert.equal(computePercentageAmount(undefined, 1), "");
    assert.equal(computePercentageAmount(-5, 0.5), "");
    assert.equal(computePercentageAmount(100, -0.2), "");
    assert.equal(computePercentageAmount(100, 0), "");
    assert.equal(computePercentageAmount(Number.NaN, 0.5), "");
    assert.equal(computePercentageAmount(100, Number.NaN), "");
  });
});

describe("getChartThemePalette", () => {
  it("returns Warm Obsidian dark palette when resolvedTheme is 'dark'", () => {
    assert.deepEqual(getChartThemePalette("dark"), {
      colorTheme: "dark",
      backgroundColor: "#14110E",
      widgetFontColor: "#F4F1ED",
      fontColor: "#9D968F",
      gridLineColor: "rgba(244, 241, 237, 0.08)",
      positiveStroke: "#4ADE80",
      negativeStroke: "#F87171",
    });
  });

  it("returns Bone White light palette for 'light' and undefined", () => {
    const expectedLight = {
      colorTheme: "light",
      backgroundColor: "#ffffff",
      widgetFontColor: "#15100E",
      fontColor: "#59504B",
      gridLineColor: "rgba(21, 16, 14, 0.06)",
      positiveStroke: "#157347",
      negativeStroke: "#C81E32",
    };

    assert.deepEqual(getChartThemePalette("light"), expectedLight);
    assert.deepEqual(getChartThemePalette(undefined), expectedLight);
  });
});
