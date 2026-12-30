import test from "node:test";
import assert from "node:assert/strict";
import { contrast, customTone, inkOn, usedTones } from "./announcementTone.ts";

test("text is readable (4.5:1) on every colour", () => {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  for (let r = 0; r < 256; r += 5)
    for (let g = 0; g < 256; g += 5)
      for (let b = 0; b < 256; b += 5) {
        const color = `#${hex(r)}${hex(g)}${hex(b)}`;
        assert.ok(contrast(color, inkOn(color)) >= 4.5, color);
      }
});

test("dark colours get white text and light colours get black", () => {
  assert.equal(inkOn("#0e1a38"), "#ffffff");
  assert.equal(inkOn("#FFF4B8"), "#000000");
});

test("a tone needs a name and a real colour", () => {
  assert.deepEqual(customTone({ tone_name: "Holiday", tone_color: "#7c3aed" }), {
    name: "Holiday",
    color: "#7c3aed",
  });
  assert.equal(customTone({}), null);
  assert.equal(customTone({ tone_name: "Holiday", tone_color: null }), null);
  assert.equal(customTone({ tone_name: "Holiday", tone_color: "red;x:url(a)" }), null);
});

test("used tones are listed once, whatever the letter case", () => {
  const tones = usedTones([
    { tone_name: "Holiday", tone_color: "#7C3AED" },
    { tone_name: null, tone_color: null },
    { tone_name: "holiday", tone_color: "#7c3aed" },
    { tone_name: "Holiday", tone_color: "#ff0000" },
  ]);
  assert.deepEqual(tones.map((t) => t.color), ["#7C3AED", "#ff0000"]);
});
