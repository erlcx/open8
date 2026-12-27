import { expect, it } from "vitest";

import { addDays, dayAt, requiredDay, startOfDay } from "../src/lib/days";

it("starts a day at midnight in the time zone", () => {
  expect(startOfDay("2027-01-04", "UTC").toISOString()).toBe("2027-01-04T00:00:00.000Z");
  expect(startOfDay("2027-01-04", "America/New_York").toISOString()).toBe("2027-01-04T05:00:00.000Z");
  expect(startOfDay("2027-01-04", "Pacific/Auckland").toISOString()).toBe("2027-01-03T11:00:00.000Z");
});

it("follows the clocks changing", () => {
  const hours = (day: string, zone: string) =>
    (startOfDay(addDays(day, 1), zone).getTime() - startOfDay(day, zone).getTime()) / 3_600_000;
  expect(hours("2027-03-28", "Europe/London")).toBe(23);
  expect(hours("2027-10-31", "Europe/London")).toBe(25);
  expect(hours("2027-11-07", "America/New_York")).toBe(25);
  // Midnight itself is skipped, or happens twice.
  expect(startOfDay("2024-09-08", "America/Santiago").toISOString()).toBe("2024-09-08T04:00:00.000Z");
  expect(startOfDay("2024-11-03", "America/Havana").toISOString()).toBe("2024-11-03T04:00:00.000Z");
});

it("knows which day it is somewhere", () => {
  const moment = new Date("2027-01-01T02:00:00Z");
  expect(dayAt(moment, "America/New_York")).toBe("2026-12-31");
  expect(dayAt(moment, "Europe/Lisbon")).toBe("2027-01-01");
});

it("counts over months and years", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
});

it("only takes days that exist", () => {
  expect(requiredDay("2028-02-29", "day")).toBe("2028-02-29");
  for (const wrong of ["2027-02-29", "2027-1-4", "tomorrow", 5, undefined]) {
    expect(() => requiredDay(wrong, "day")).toThrow("day must be a day");
  }
});
