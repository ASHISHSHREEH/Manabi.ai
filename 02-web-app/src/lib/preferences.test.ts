import assert from "node:assert/strict";
import { test } from "node:test";
import { isFinishedDate, landingLevel, parseDailyGoal, withDefaults } from "./preferences.ts";

test("only what the student changed replaces a default", () => {
  assert.equal(withDefaults(null).furigana, true);
  const prefs = withDefaults({ furigana: false, language: "ne" });
  assert.equal(prefs.furigana, false);
  assert.equal(prefs.language, "ne");
  assert.equal(prefs.session_size, 20);
});

test("a daily goal must be a whole number from 5 to 200", () => {
  assert.equal(parseDailyGoal(" 45 "), 45);
  assert.equal(parseDailyGoal("5"), 5);
  assert.equal(parseDailyGoal("200"), 200);
  for (const bad of ["", "4", "201", "12.5", "-20", "1e2", "abc"]) {
    assert.equal(parseDailyGoal(bad), null, bad);
  }
});

test("a half-typed year is not a finished date", () => {
  assert.equal(isFinishedDate("2027-07-04"), true);
  assert.equal(isFinishedDate("0202-07-04"), false);
  assert.equal(isFinishedDate(""), false);
});

test("the main level wins over the last studied level and the next exam", () => {
  const known = new Set(["N2", "N3", "N4"]);
  assert.equal(landingLevel({ main: "N2", lastStudied: "N3", nextExam: "N4" }, known), "N2");
  assert.equal(landingLevel({ main: null, lastStudied: "N3", nextExam: "N4" }, known), "N3");
  assert.equal(landingLevel({ main: "ALL", lastStudied: null, nextExam: "N4" }, known), "N4");
  assert.equal(landingLevel({}, known), null);
});
