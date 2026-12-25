import test from "node:test";
import assert from "node:assert/strict";
import { AnswerSaver, type AnswerPayload } from "./answerSaver.ts";

const pick = (id: string): AnswerPayload => ({
  selected_option_id: id,
  marked_for_review: false,
  time_spent_sec: 1,
});

test("a quick change of answer is saved last, after the first save finishes", async () => {
  const saved: string[] = [];
  const release: (() => void)[] = [];
  const saver = new AnswerSaver(async (_q, p) => {
    await new Promise<void>((resolve) => release.push(resolve));
    saved.push(p.selected_option_id ?? "");
  });
  const first = saver.save("q1", pick("a"));
  void saver.save("q1", pick("b"));
  void saver.save("q1", pick("c"));
  assert.equal(release.length, 1, "only one request at a time per question");
  release[0]();
  await new Promise((r) => setTimeout(r, 0));
  release[1]();
  await first;
  assert.deepEqual(saved, ["a", "c"]);
});

test("flush sends answers again whose save failed", async () => {
  let online = false;
  const saved = new Map<string, string | null>();
  const saver = new AnswerSaver(async (q, p) => {
    if (!online) throw new Error("offline");
    saved.set(q, p.selected_option_id);
  });
  await assert.rejects(saver.save("q1", pick("a")));
  await assert.rejects(saver.save("q2", pick("b")));
  assert.equal(await saver.flush(), 2);
  online = true;
  assert.equal(await saver.flush(), 0);
  assert.deepEqual([...saved], [["q1", "a"], ["q2", "b"]]);
});

test("flush waits for a save that is still running", async () => {
  let done = false;
  const saver = new AnswerSaver(async () => {
    await new Promise((r) => setTimeout(r, 5));
    done = true;
  });
  void saver.save("q1", pick("a"));
  assert.equal(await saver.flush(), 0);
  assert.equal(done, true);
});
