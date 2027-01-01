import assert from "node:assert/strict";
import { test } from "node:test";
import { toCsv } from "./csv.ts";

test("quotes, commas and line breaks survive, formulas do not run", () => {
  assert.equal(
    toCsv(["name", "n"], [['A "B", C\nD', -3], ["=1+1", 0], ["@x", 1]]),
    '"name","n"\r\n"A ""B"", C\nD","-3"\r\n"\'=1+1","0"\r\n"\'@x","1"',
  );
});
