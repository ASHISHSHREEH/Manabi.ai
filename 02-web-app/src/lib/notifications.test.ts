import test from "node:test";
import assert from "node:assert/strict";
import { notificationKey, unseenKeys } from "./notifications.ts";

const a = { id: "a", updated_at: "2026-12-31T00:00:00Z" };
const b = { id: "b", updated_at: "2026-12-31T00:00:00Z" };

test("only notifications the student has not seen are new", () => {
  assert.deepEqual(unseenKeys([a, b], [notificationKey(a)]), [notificationKey(b)]);
});

test("an edited notification is new again", () => {
  const edited = { ...a, updated_at: "2026-12-31T01:00:00Z" };
  assert.deepEqual(unseenKeys([edited], [notificationKey(a)]), [notificationKey(edited)]);
});

test("works before the server sends updated_at", () => {
  assert.deepEqual(unseenKeys([{ id: "a" }], ["a"]), []);
});
