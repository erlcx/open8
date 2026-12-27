import { expect, it } from "vitest";

import { accentChannels } from "./accent";

it("leaves readable colours alone, including the product defaults", () => {
  expect(accentChannels("#a4fc02")).toBe("81.1 98.4% 49.8%");
  expect(accentChannels("#fc0202")).toBe("0 98.4% 49.8%");
  expect(accentChannels("#01b7d4")).toBe("188.2 99.1% 41.8%");
});

it("lightens colours too dark to read, keeping their hue", () => {
  const [hue, saturation, lightness] = accentChannels("#1d4ed8").split(" ").map(parseFloat);
  expect([hue, saturation]).toEqual([224.3, 76.3]);
  expect(lightness).toBeGreaterThan(55);
  expect(lightness).toBeLessThan(70);
});

it("copes with black", () => {
  expect(accentChannels("#000000")).toMatch(/^0 0% 4\d/);
});
