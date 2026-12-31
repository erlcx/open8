import { expect, it } from "vitest";

import { toCsv } from "./csv";

it("quotes what would break a row", () => {
  expect(toCsv([["Name", "Hours"], ['Rosa "Ro" Lindgren', 1.5], ["Petrov, Diego", 0], ["two\nlines", 2]])).toBe(
    'Name,Hours\r\n"Rosa ""Ro"" Lindgren",1.5\r\n"Petrov, Diego",0\r\n"two\nlines",2\r\n'
  );
});

it("keeps names from running as formulas", () => {
  const names = ["=1+1", "+1", "-1", "@SUM(A1)", " =1+1", "\t=1+1"];
  expect(toCsv(names.map((name) => [name]))).toBe(names.map((name) => `'${name}\r\n`).join(""));
  expect(toCsv([['=HYPERLINK("x","y")']])).toBe(`"'=HYPERLINK(""x"",""y"")"\r\n`);
  expect(toCsv([["Rosa-Mei", -1]])).toBe("Rosa-Mei,-1\r\n");
});
