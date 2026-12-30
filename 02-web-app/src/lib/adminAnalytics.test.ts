import assert from "node:assert/strict";
import { test } from "node:test";
import { chartPoints, comparedWithBefore, percent, plural, shortDate } from "./adminAnalytics.ts";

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
