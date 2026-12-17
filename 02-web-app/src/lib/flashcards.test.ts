import assert from "node:assert/strict";
import { test } from "node:test";
import { getFlashcardTaskKey } from "./flashcards.ts";
import type { Question } from "../types/question.ts";

function q(partial: Partial<Question>): Question {
  return {
    id: "q1",
    exam: "N3",
    section: "vocabulary",
    question: "",
    choices: [],
    ...partial,
  };
}

test("reading-section question returns the reading key (not 'meaning'), even with 【】 markup", () => {
  // This is the reported bug: a reading passage titled with 【…】 and non-kana choices was
  // mis-classified as a vocabulary 'closest meaning' task.
  const result = getFlashcardTaskKey(
    q({
      section: "reading",
      question: "【山田さんの手紙】次の文章を読んで、質問に答えてください。",
      choices: ["正しい", "間違い", "わからない", "どちらでもない"],
    }),
  );
  assert.equal(result, "hub.flashcard.task.reading");
});

test("vocabulary with 【kanji】 highlight and kanji choices -> meaning", () => {
  const result = getFlashcardTaskKey(
    q({
      section: "vocabulary",
      question: "【増加】の意味に最も近いものはどれですか。",
      choices: ["増える", "減る", "変わる", "止まる"],
    }),
  );
  assert.equal(result, "hub.flashcard.task.meaning");
});

test("vocabulary with 【kanji】 and kana-only choices -> reading", () => {
  const result = getFlashcardTaskKey(
    q({
      section: "vocabulary",
      question: "【増加】の読み方はどれですか。",
      choices: ["ぞうか", "ぞうが", "そうか", "じょうか"],
    }),
  );
  assert.equal(result, "hub.flashcard.task.reading");
});

test("grammar fill-in-the-blank -> blank", () => {
  const result = getFlashcardTaskKey(
    q({
      section: "grammar",
      question: "わたしは　まいにち　コーヒーを（　）ます。",
      choices: ["のみ", "たべ", "み", "き"],
    }),
  );
  assert.equal(result, "hub.flashcard.task.blank");
});

test("anything else -> general", () => {
  const result = getFlashcardTaskKey(
    q({ section: "grammar", question: "Choose the best answer.", choices: ["a", "b"] }),
  );
  assert.equal(result, "hub.flashcard.task.general");
});
