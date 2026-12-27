import { afterEach, expect, it, vi } from "vitest";

import { createLimiter, isWriteFromAnotherSite } from "./server";

afterEach(() => vi.useRealTimers());

it("spots writes from other sites", () => {
  const from = (method: string, origin?: string) =>
    isWriteFromAnotherSite({ method, headers: { origin } });
  expect(from("POST", "http://localhost:5174")).toBe(false);
  expect(from("POST")).toBe(false);
  expect(from("GET", "https://evil.example")).toBe(false);
  expect(from("POST", "https://evil.example")).toBe(true);
  expect(from("POST", "null")).toBe(true);
});

it("limits each key on its own, until the window ends", () => {
  vi.useFakeTimers();
  const allowed = createLimiter(60_000, 2);
  expect([allowed("a"), allowed("a"), allowed("a"), allowed("b")]).toEqual([
    true,
    true,
    false,
    true
  ]);
  vi.advanceTimersByTime(60_001);
  expect(allowed("a")).toBe(true);
});
