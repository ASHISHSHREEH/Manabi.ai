import assert from "node:assert/strict";
import { test } from "node:test";
import { chartPoints, comparedWithBefore, percent, plural, shortDate, studyTrend } from "./adminAnalytics.ts";

function days(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, 3 + i)).toISOString().slice(0, 10),
    right: i,
    wrong: 1,
    blank: 2,
  }));
}

test("30 days stay daily, 90 days become weeks, and nothing is lost", () => {
  for (const [n, bars] of [[1, 1], [7, 7], [30, 30], [90, 13]]) {
    const input = days(n);
    const points = chartPoints(input);
    assert.equal(points.length, bars);
    assert.equal(points.reduce((s, p) => s + p.right, 0), input.reduce((s, d) => s + d.right, 0));
    assert.equal(points.reduce((s, p) => s + p.wrong + p.blank, 0), n * 3);
    assert.equal(points[0].date, input[0].date);
  }
  const last = chartPoints(days(90)).at(-1)!;
  assert.equal(last.label, "Dec 25 to Dec 31");
});

test("a day without answers has no accuracy, instead of 0%", () => {
  const [none, blankOnly, some] = chartPoints([
    { date: "2026-12-01", right: 0, wrong: 0, blank: 0 },
    { date: "2026-12-02", right: 0, wrong: 0, blank: 40 },
    { date: "2026-12-03", right: 1, wrong: 2 },
  ]);
  assert.equal(none.accuracy, null);
  assert.equal(blankOnly.accuracy, null);
  assert.equal(some.accuracy, 33.3);
  assert.deepEqual(chartPoints([]), []);
});

test("wording", () => {
  assert.equal(shortDate("2026-01-05"), "Jan 5");
  assert.equal(comparedWithBefore(5, 2, 7), "3 more than the 7 days before");
  assert.equal(comparedWithBefore(2, 5, 7), "3 fewer than the 7 days before");
  assert.equal(comparedWithBefore(0, 0, 30), "Same as the 30 days before");
  assert.equal(percent(null), "–");
  assert.equal(percent(0), "0%");
  assert.equal(plural(1, "student"), "1 student");
  assert.equal(plural(0, "student"), "0 students");
});

test("study trend: days studied, days possible and progress", () => {
  const day = (i: number, right = 0, wrong = 0) => ({ date: `2026-12-${String(i).padStart(2, "0")}`, right, wrong });
  const long = "2026-01-01T00:00:00Z";
  const input = [day(1, 5, 5), day(2), day(3), day(4), day(5, 8, 2), day(6), day(7)];
  assert.deepEqual(studyTrend(input, long), {
    daysStudied: 2, daysPossible: 7, joinedInPeriod: false, lastStudied: "2026-12-05",
    halves: { before: 50, now: 80, days: 3 },
  });
  // Joined on the 5th: three days were possible, and there is no older half to compare with.
  const fresh = studyTrend(input.map((d) => (d.date < "2026-12-05" ? day(+d.date.slice(8)) : d)), "2026-12-05T03:00:00Z");
  assert.deepEqual([fresh.daysStudied, fresh.daysPossible, fresh.joinedInPeriod, fresh.halves], [1, 3, true, null]);
  // 9 answers are too few to compare, 10 are enough.
  assert.equal(studyTrend([day(1, 9), day(2, 10)], long).halves, null);
  assert.deepEqual(studyTrend([day(1, 10), day(2, 0, 10)], long).halves, { before: 100, now: 0, days: 1 });
  // Never more days studied than possible, even when the two clocks disagree about the date.
  assert.equal(studyTrend([day(1, 1), day(2, 1)], "2026-12-02T00:10:00Z").daysPossible, 2);
  assert.deepEqual(studyTrend([], long).lastStudied, null);
});
