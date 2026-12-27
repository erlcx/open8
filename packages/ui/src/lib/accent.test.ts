import { expect, it } from "vitest";

import { textOn, visibleFill } from "./accent";

it("leaves colours that show up on the page alone", () => {
  for (const hex of ["#17807e", "#a4fc02", "#fc0202", "#ffffff"]) expect(visibleFill(hex)).toBe(hex);
});

it("lightens colours that would sink into the page, even black", () => {
  expect(visibleFill("#1a1a5e")).not.toBe("#1a1a5e");
  expect(visibleFill("#000000")).toMatch(/^#([5-7][0-9a-f])\1\1$/);
});

it("puts dark text on light colours and white on dark ones", () => {
  expect(textOn("#17807e")).toBe("#ffffff");
  expect(textOn("#a92b22")).toBe("#ffffff");
  expect(textOn("#a4fc02")).not.toBe("#ffffff");
  expect(textOn("#ffd400")).not.toBe("#ffffff");
});
