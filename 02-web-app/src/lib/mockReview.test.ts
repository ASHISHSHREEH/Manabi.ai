import test from "node:test";
import assert from "node:assert/strict";
import { reviewSummary } from "./mockReview.ts";

test("a reading question is summarised by its title and question", () => {
  assert.equal(reviewSummary("【文章A】\n長い文章。\n\n続き。\n\n正しいものはどれか。"), "【文章A】\n正しいものはどれか。");
});

test("a question without a passage is shown whole", () => {
  assert.equal(reviewSummary("彼は【柔軟】な人だ。"), "彼は【柔軟】な人だ。");
});

test("spoken dialogue stays out of the summary when there is audio", () => {
  const prompt = "【N2 聴解 問題1 課題理解｜会議】\n男「資料は？」\n女「あります。」\n\n何をしますか。";
  assert.equal(reviewSummary(prompt, "https://x/a.mp3"), "【N2 聴解 問題1 課題理解｜会議】\n\n何をしますか。");
});
