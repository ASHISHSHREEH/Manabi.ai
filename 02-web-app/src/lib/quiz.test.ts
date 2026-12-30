import test from "node:test";
import assert from "node:assert/strict";
import {
  choiceFeedback,
  filterQuestions,
  hasSpokenOnlyChoices,
  hideListeningSpoilers,
  optionIdFor,
  prepareSessionQuestions,
  splitListeningPrompt,
  stripChoiceLabel,
} from "./quiz.ts";
import type { PracticeGrade, Question } from "../types/question.ts";

const sampleQuestion: Question = {
  id: "001",
  exam: "N2",
  section: "grammar",
  question: "Sample",
  choices: ["1. のに", "2. から", "3. ので", "4. ても"],
};

test("optionIdFor builds the backend option id scheme", () => {
  assert.equal(optionIdFor("N2-001", 0), "N2-001::opt-0");
  assert.equal(optionIdFor("N2-001", 3), "N2-001::opt-3");
});

test("filterQuestions filters by exam and section", () => {
  const list: Question[] = [
    sampleQuestion,
    { ...sampleQuestion, id: "002", exam: "JFT", section: "vocabulary" },
  ];
  assert.equal(filterQuestions(list, "ALL", "ALL").length, 2);
  assert.equal(filterQuestions(list, "N2", "ALL").length, 1);
  assert.equal(filterQuestions(list, "ALL", "vocabulary").length, 1);
  assert.equal(filterQuestions(list, "N2", "vocabulary").length, 0);
});

test("stripChoiceLabel removes leading choice numbers/letters without dropping numbers in text", () => {
  assert.equal(stripChoiceLabel("2. しょるい"), "しょるい");
  assert.equal(stripChoiceLabel("1. 10月13日以降"), "10月13日以降");
  assert.equal(stripChoiceLabel("B) Banana"), "Banana");
  assert.equal(stripChoiceLabel("plain"), "plain");
});

test("prepareSessionQuestions shuffles choice order while keeping stable, answer-free option ids", () => {
  let seed = 0.2;
  const deterministicRandom = () => {
    seed = (seed + 0.37) % 1;
    return seed;
  };

  const [prepared] = prepareSessionQuestions([sampleQuestion], deterministicRandom);
  assert.equal(prepared.choices.length, 4);

  // No correctness/answer data is present client-side — only display + backend ids.
  for (const choice of prepared.choices) {
    assert.ok(!("isCorrect" in choice));
    assert.equal(choice.optionId, optionIdFor(sampleQuestion.id, choice.originalIndex));
    assert.equal(choice.displayText, stripChoiceLabel(choice.originalText));
  }

  // Every original choice is present exactly once after shuffling.
  const indices = prepared.choices.map((c) => c.originalIndex).sort();
  assert.deepEqual(indices, [0, 1, 2, 3]);
});

test("prepareSessionQuestions keeps listening choices in the order the audio reads them", () => {
  const listening: Question = { ...sampleQuestion, id: "L01", section: "listening" };
  // randomFn 0 always moves choices, so an unshuffled result is not luck.
  const [heard, read] = prepareSessionQuestions([listening, sampleQuestion], () => 0);
  assert.deepEqual(heard.choices.map((c) => c.originalIndex), [0, 1, 2, 3]);
  assert.notDeepEqual(read.choices.map((c) => c.originalIndex), [0, 1, 2, 3]);
});

test("splitListeningPrompt hides the spoken dialogue but keeps title, scene and question", () => {
  const prompt =
    "【N4 聴解 問題2｜理由】\n（ナレーター）女の人と男の人が話しています。\n女「飼わないんですか。」\n男「アパートがだめなんです。」\n\n男の人はどうして犬を飼っていませんか。";
  const { visible, transcript } = splitListeningPrompt(prompt);
  assert.equal(visible, "【N4 聴解 問題2｜理由】\n\n男の人はどうして犬を飼っていませんか。");
  assert.ok(transcript.startsWith("（ナレーター）"));
  assert.ok(transcript.includes("男「アパートがだめなんです。」"));

  const scene = "【問題3】\n［場面］駅。\n前の人がかばんを落としました。何と言いますか。";
  assert.deepEqual(splitListeningPrompt(scene), { visible: scene, transcript: "" });
});

test("hasSpokenOnlyChoices hides choices only for tasks whose choices are read aloud", () => {
  const audio = "https://example.com/a.mp3";
  assert.equal(hasSpokenOnlyChoices("【N4 聴解 問題3 発話表現｜お会計】\n［場面］店。", audio), true);
  assert.equal(hasSpokenOnlyChoices("【N4 聴解 問題4 即時応答｜さそい】\n男「…」", audio), true);
  assert.equal(hasSpokenOnlyChoices("【N2 聴解 問題3 概要理解｜眠れない人へ】", audio), true);
  assert.equal(hasSpokenOnlyChoices("【N4 聴解 問題1 課題理解｜会議の準備】", audio), false);
  assert.equal(hasSpokenOnlyChoices("【N4 聴解 問題2 ポイント理解｜夏休み】", audio), false);
  assert.equal(hasSpokenOnlyChoices("【N2 聴解 問題5 統合理解｜家族旅行】", audio), true);
  assert.equal(hasSpokenOnlyChoices("【N2 聴解 問題5 統合理解 質問1｜週末のイベント】", audio), false);
  // No audio: the printed text is the only source of the choices.
  assert.equal(hasSpokenOnlyChoices("【N4 聴解 問題4 即時応答｜さそい】", null), false);
});

test("hideListeningSpoilers hides the N2/N3 topic, and the 概要理解 question, before answering", () => {
  assert.equal(
    hideListeningSpoilers("【N2 聴解 問題3 概要理解｜眠れない人へ】\n\n医者が言いたいことは何ですか。"),
    "【N2 聴解 問題3 概要理解】"
  );
  assert.equal(
    hideListeningSpoilers("【N2 聴解 問題1 課題理解｜歯医者の予約】\n\n男の人は次にいつ来ますか。"),
    "【N2 聴解 問題1 課題理解】\n\n男の人は次にいつ来ますか。"
  );
  assert.equal(
    hideListeningSpoilers("【N2 聴解 問題5 統合理解 質問2｜お勧めの本】\n\n質問2。女の人は、どの本を買いますか。"),
    "【N2 聴解 問題5 統合理解 質問2】"
  );
  assert.equal(
    hideListeningSpoilers("【N3 聴解 問題3 概要理解｜傘のサービス】\n\n女の人は主に何について話していますか。"),
    "【N3 聴解 問題3 概要理解】"
  );
  assert.equal(
    hideListeningSpoilers("【N3 聴解 問題4 発話表現｜電車の席】\n［場面］電車の中。\n何と言いますか。"),
    "【N3 聴解 問題4 発話表現】\n［場面］電車の中。\n何と言いますか。"
  );
  const n4 = "【N4 聴解 問題4 即時応答｜さそい】\n\nこの発言に対する返事として、最もよいものはどれか。";
  assert.equal(hideListeningSpoilers(n4), n4);
});

const sampleGrade: PracticeGrade = {
  question_id: "001",
  is_correct: false,
  correct_option_id: "001::opt-3",
  explanation: "た + としても = even if.",
  options: [
    { id: "001::opt-0", text: "のに", is_correct: false, explanation: "のに = although." },
    { id: "001::opt-1", text: "から", is_correct: false, explanation: null },
    { id: "001::opt-3", text: "ても", is_correct: true, explanation: "ても = even if." },
  ],
};

test("choiceFeedback reveals nothing before the question is graded", () => {
  assert.equal(choiceFeedback(undefined, "001::opt-3", undefined), null);
  // The tapped choice, while the server is still checking it.
  assert.equal(choiceFeedback(undefined, "001::opt-3", "001::opt-3"), null);
});

test("choiceFeedback puts each reason in its own box and the rule in the correct one", () => {
  assert.deepEqual(choiceFeedback(sampleGrade, "001::opt-0", "001::opt-0"), {
    tone: "picked-wrong",
    tag: "Your pick · Wrong",
    reason: "のに = although.",
    rule: "",
  });
  assert.deepEqual(choiceFeedback(sampleGrade, "001::opt-1", "001::opt-0"), {
    tone: "other",
    tag: null,
    reason: "",
    rule: "",
  });
  assert.deepEqual(choiceFeedback(sampleGrade, "001::opt-3", "001::opt-0"), {
    tone: "correct",
    tag: "Correct answer",
    reason: "ても = even if.",
    rule: "た + としても = even if.",
  });
});

test("choiceFeedback marks a right pick and does not print the same text twice", () => {
  const fb = choiceFeedback(
    { ...sampleGrade, is_correct: true, explanation: "ても = even if." },
    "001::opt-3",
    "001::opt-3"
  );
  assert.equal(fb?.tag, "Your pick · Correct");
  assert.equal(fb?.rule, "");
});

test("choiceFeedback still shows the rule when choices have no reasons of their own", () => {
  const bare = {
    ...sampleGrade,
    options: sampleGrade.options.map((o) => ({ ...o, explanation: null })),
  };
  const fb = choiceFeedback(bare, "001::opt-3", "001::opt-0");
  assert.equal(fb?.reason, "");
  assert.equal(fb?.rule, "た + としても = even if.");
});

test("choiceFeedback drops the leading Correct that the tag already says", () => {
  const reasonFor = (explanation: string) =>
    choiceFeedback(
      {
        ...sampleGrade,
        options: [{ id: "001::opt-3", text: "ても", is_correct: true, explanation }],
      },
      "001::opt-3",
      undefined
    )?.reason;
  assert.equal(reasonFor("Correct: she means it is optional."), "She means it is optional.");
  assert.equal(reasonFor("Correct."), "");
  assert.equal(reasonFor("Correctness matters."), "Correctness matters.");
});
