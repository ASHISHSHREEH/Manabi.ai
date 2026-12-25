import assert from "node:assert/strict";
import { test } from "node:test";
import { createServerWake } from "./serverWake.ts";

const FAST = { retryMs: 5, noticeMs: 10, giveUpMs: 500 };

test("sleeping server: retries by itself, shows the notice, then clears it", async () => {
  let calls = 0;
  const wake = createServerWake({
    ...FAST,
    probe: async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return calls >= 8;
    },
  });
  const seen: string[] = [];
  wake.subscribe(() => seen.push(wake.getStatus()));
  await wake.ensureAwake();
  assert.equal(calls, 8);
  assert.deepEqual(seen, ["waking", "ok"]);
});

test("slow first answer (request held while booting) also shows the notice", async () => {
  const wake = createServerWake({
    ...FAST,
    probe: () => new Promise((resolve) => setTimeout(() => resolve(true), 40)),
  });
  const seen: string[] = [];
  wake.subscribe(() => seen.push(wake.getStatus()));
  await wake.ensureAwake();
  assert.deepEqual(seen, ["waking", "ok"]);
});

test("awake server: no notice, one shared check, then no more checks while fresh", async () => {
  let calls = 0;
  let clock = 0;
  const wake = createServerWake({
    ...FAST,
    freshMs: 1000,
    now: () => clock,
    probe: async () => {
      calls += 1;
      return true;
    },
  });
  let changes = 0;
  wake.subscribe(() => (changes += 1));
  await Promise.all([wake.ensureAwake(), wake.ensureAwake(), wake.ensureAwake()]);
  await wake.ensureAwake();
  assert.equal(calls, 1);
  clock = 1500;
  await wake.ensureAwake();
  assert.equal(calls, 2);
  wake.markUnreachable();
  await wake.ensureAwake();
  assert.equal(calls, 3);
  assert.equal(changes, 0);
});

test("gives up with a message a student can use, and can try again later", async () => {
  let up = false;
  const wake = createServerWake({ ...FAST, giveUpMs: 30, probe: async () => up });
  await assert.rejects(wake.ensureAwake(), (err: Error) => {
    assert.match(err.message, /try again in a minute/);
    assert.doesNotMatch(err.message, /npm|backend|http/);
    return true;
  });
  assert.equal(wake.getStatus(), "ok");
  up = true;
  await wake.ensureAwake();
});

test("offline device: says so instead of blaming the server", async () => {
  let calls = 0;
  const wake = createServerWake({
    ...FAST,
    isOnline: () => false,
    probe: async () => ++calls >= 6,
  });
  const seen: string[] = [];
  wake.subscribe(() => seen.push(wake.getStatus()));
  await wake.ensureAwake();
  assert.deepEqual(seen, ["offline", "ok"]);
});
