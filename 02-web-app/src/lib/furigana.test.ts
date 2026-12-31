import assert from "node:assert/strict";
import { test } from "node:test";
import { furiganaRuns } from "./furigana.ts";

const shown = (text: string, marked?: string | null) =>
  furiganaRuns(text, marked).map((r) => [text.slice(r.start, r.end), r.reading]);

test("puts each reading on its own kanji", () => {
  assert.deepEqual(shown("ごみを捨てる箱", "ごみを{捨|す}てる{箱|はこ}"), [
    ["捨", "す"],
    ["箱", "はこ"],
  ]);
});

test("no readings from the server means no furigana", () => {
  assert.deepEqual(shown("ごみを捨てる", null), []);
  assert.deepEqual(shown("ごみを捨てる", undefined), []);
});

test("text that differs from the marked text stays plain", () => {
  assert.deepEqual(shown("ごみを拾う箱", "ごみを{捨|す}てる{箱|はこ}"), []);
});

test("still lines up when the dialogue in the middle is hidden", () => {
  const marked = "題\n男「{箱|はこ}」\n女「{棚|たな}」\n\n{棚|たな}はどこですか。";
  assert.deepEqual(shown("題\n\n棚はどこですか。", marked), [["棚", "たな"]]);
  assert.deepEqual(shown("男「箱」\n女「棚」", marked), [
    ["箱", "はこ"],
    ["棚", "たな"],
  ]);
});
