import test from "node:test";
import assert from "node:assert/strict";
import { estimateMock } from "./mockEstimate.ts";
import type { ExamCatalogItem } from "../types/question.ts";

const section = (name: string, target: number, available: number, minutes: number) => ({
  section: name,
  label: name,
  target_count: target,
  available_count: available,
  duration_sec: minutes * 60,
});

const exam = (listeningAvailable: number): ExamCatalogItem => ({
  code: "N2",
  name: "JLPT N2",
  scoring_model: "jlpt_180",
  pass_total: 90,
  max_score: 180,
  duration_sec: 155 * 60,
  total_available: 0,
  pass_rule_summary: "",
  sections: [section("reading", 75, 300, 105), section("listening", 32, listeningAvailable, 50)],
});

test("a full mock has every question and the full time", () => {
  assert.deepEqual(estimateMock(exam(106), "full", ""), { questions: 107, durationSec: 155 * 60 });
});

test("a section without questions gives up only its own time", () => {
  assert.deepEqual(estimateMock(exam(0), "full", ""), { questions: 75, durationSec: 105 * 60 });
});

test("a sprint gets a proportional share of the time", () => {
  assert.deepEqual(estimateMock(exam(106), "full", "", 20), {
    questions: 20,
    durationSec: Math.round((155 * 60 * 20) / 107),
  });
});

test("a section mock uses the section's own time", () => {
  assert.deepEqual(estimateMock(exam(106), "section", "listening"), {
    questions: 32,
    durationSec: 50 * 60,
  });
  assert.equal(estimateMock(undefined, "full", "").questions, 0);
});
