import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAgo, pageInfo, wrongChoiceNote } from "./studentAnswers.ts";

test("formatAgo changes unit at each edge and never goes negative", () => {
  const now = Date.parse("2026-12-31T00:00:00Z");
  const ago = (seconds: number) => formatAgo(new Date(now - seconds * 1000).toISOString(), now);
  assert.equal(ago(-120), "just now"); // the computer's clock is behind the server
  assert.equal(ago(59), "just now");
  assert.equal(ago(60), "1 min ago");
  assert.equal(ago(3599), "59 min ago");
  assert.equal(ago(3600), "1 h ago");
  assert.equal(ago(86_399), "23 h ago");
  assert.equal(ago(86_400), "1 day ago");
  assert.equal(ago(172_800), "2 days ago");
});

test("wrongChoiceNote never claims a choice we do not have", () => {
  assert.equal(wrongChoiceNote("none", true), "");
  assert.equal(wrongChoiceNote("chosen", false), "");
  assert.match(wrongChoiceNote("chosen", true), /earlier mistake/);
  assert.match(wrongChoiceNote("blank", false), /empty/);
  assert.match(wrongChoiceNote("unknown", false), /not saved/);
  assert.match(wrongChoiceNote("unknown", true), /Right the last time/);
});

test("pageInfo covers first, middle, last and empty pages", () => {
  assert.deepEqual(pageInfo(0, 25, 60), { label: "1–25 of 60", hasPrevious: false, hasNext: true });
  assert.deepEqual(pageInfo(25, 25, 60), { label: "26–50 of 60", hasPrevious: true, hasNext: true });
  assert.deepEqual(pageInfo(50, 25, 60), { label: "51–60 of 60", hasPrevious: true, hasNext: false });
  assert.deepEqual(pageInfo(25, 25, 50), { label: "26–50 of 50", hasPrevious: true, hasNext: false });
  assert.deepEqual(pageInfo(0, 25, 0), { label: "0–0 of 0", hasPrevious: false, hasNext: false });
});
