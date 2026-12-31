import assert from "node:assert/strict";
import { test } from "node:test";
import { contactHref } from "./supportContact.ts";

test("emails and https links can be tapped, anything else is plain text", () => {
  assert.equal(contactHref(" help@sakura.jp "), "mailto:help@sakura.jp");
  assert.equal(contactHref("https://line.me/ti/p/abc"), "https://line.me/ti/p/abc");
  for (const text of ["", "LINE: sakura123", "javascript:alert(1)", "http://x.jp", "mail help@x.jp"]) {
    assert.equal(contactHref(text), null);
  }
});
