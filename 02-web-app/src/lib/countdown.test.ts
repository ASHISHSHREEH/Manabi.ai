import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCountdown, tokyoToday } from "./countdown.ts";

test("none: no dates set at all", () => {
  assert.deepEqual(resolveCountdown({}, new Date("2026-12-10T00:00:00Z")), {
    status: "none",
  });
  assert.deepEqual(resolveCountdown(undefined, new Date("2026-12-10T00:00:00Z")), {
    status: "none",
  });
  // A malformed value is ignored -> treated as no valid dates.
  assert.deepEqual(resolveCountdown({ N2: "soon" }, new Date("2026-12-10T00:00:00Z")), {
    status: "none",
  });
});

test("past: dates exist but all are behind us", () => {
  const r = resolveCountdown({ N2: "2020-01-01" }, new Date("2026-12-10T00:00:00Z"));
  assert.equal(r.status, "past");
});

test("upcoming: picks the nearest future date by name", () => {
  const r = resolveCountdown(
    { N1: "2027-01-01", N2: "2026-07-01" },
    new Date("2026-01-01T00:00:00Z"),
  );
  assert.equal(r.status, "upcoming");
  if (r.status === "upcoming") {
    assert.equal(r.exam, "N2");
    assert.equal(r.date, "2026-07-01");
    assert.ok(r.daysLeft > 0);
  }
});

test("today: an exam dated today reads as 0 days, still upcoming (not 'past')", () => {
  const now = new Date("2026-12-10T03:00:00Z"); // 12:00 JST on 2026-12-10
  const today = tokyoToday(now);
  const r = resolveCountdown({ N2: today }, now);
  assert.equal(r.status, "upcoming");
  if (r.status === "upcoming") assert.equal(r.daysLeft, 0);
});

test("midnight boundary flips exactly at Tokyo midnight (not UTC)", () => {
  const exam = "2026-12-11";
  // 23:59 JST on 2026-12-10  (== 14:59Z) -> today is the 10th -> 1 day left.
  const before = resolveCountdown({ N2: exam }, new Date("2026-12-10T14:59:00Z"));
  assert.equal(before.status, "upcoming");
  if (before.status === "upcoming") assert.equal(before.daysLeft, 1);

  // 00:00 JST on 2026-12-11 (== 15:00Z) -> today is the 11th -> exam is today (0).
  const after = resolveCountdown({ N2: exam }, new Date("2026-12-10T15:00:00Z"));
  assert.equal(after.status, "upcoming");
  if (after.status === "upcoming") assert.equal(after.daysLeft, 0);
});

test("tokyoToday is the JST calendar date, not UTC", () => {
  // 15:00Z is already the next day in Tokyo (UTC+9).
  assert.equal(tokyoToday(new Date("2026-12-10T15:00:00Z")), "2026-12-11");
  assert.equal(tokyoToday(new Date("2026-12-10T14:59:00Z")), "2026-12-10");
});
