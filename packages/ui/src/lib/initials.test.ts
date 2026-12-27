import { expect, it } from "vitest";

import { initials } from "../components/identity";

it("takes a person's initials from names and usernames", () => {
  expect(initials("Rosa Lindgren")).toBe("RL");
  expect(initials("Mei de la Cruz Santos")).toBe("MS");
  expect(initials("DiegoPetrov")).toBe("DP");
  expect(initials("LenaReyes_66")).toBe("L6");
  expect(initials("kai")).toBe("K");
  expect(initials("Élise Øster")).toBe("ÉØ");
  expect(initials("???")).toBe("");
});
