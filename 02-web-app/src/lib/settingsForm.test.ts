import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsChanges, toDraft } from "./settingsForm.ts";

const saved = {
  site_name: "Manabi Prep",
  registration_enabled: true,
  guest_access_enabled: true,
  maintenance_mode: false,
  default_language: "en",
  support_contact: "",
  maintenance_message: "",
  default_daily_target: 20,
  max_students: 0,
  tutor_daily_limit: 20,
  tutor_monthly_budget_usd: 5,
  updated_at: null,
  updated_by: null,
};

test("nothing changed sends nothing", () => {
  assert.deepEqual(settingsChanges(saved, toDraft(saved)), { changes: {}, error: "" });
  // Extra spaces and another way to write the same number are not a change.
  const same = { ...toDraft(saved), site_name: " Manabi Prep ", tutor_monthly_budget_usd: "5.0" };
  assert.deepEqual(settingsChanges(saved, same).changes, {});
});

test("only the changed fields are sent, zero and off included", () => {
  const draft = { ...toDraft(saved), registration_enabled: false, tutor_daily_limit: "0" };
  assert.deepEqual(settingsChanges(saved, draft), {
    changes: { registration_enabled: false, tutor_daily_limit: 0 },
    error: "",
  });
});

test("what cannot be saved is explained", () => {
  const error = (part: object) => settingsChanges(saved, { ...toDraft(saved), ...part }).error;
  assert.match(error({ site_name: "  " }), /blank/);
  for (const value of ["", "4", "201", "10.5", "abc", "-1"]) {
    assert.match(error({ default_daily_target: value }), /^Daily goal/);
  }
  assert.match(error({ max_students: "" }), /^Student places/);
  assert.equal(error({ tutor_monthly_budget_usd: "2.50" }), "");
});
