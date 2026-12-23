import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { getScenePicture } from "./scenePictures.ts";

const PUBLIC = new URL("../../public", import.meta.url);
const questions: { id: string; question: string }[] = JSON.parse(
  readFileSync(new URL("../../data/questions.json", import.meta.url), "utf8")
);

test("getScenePicture replaces the written scene with the picture", () => {
  const picture = getScenePicture(
    "N4-L18",
    "【N4 聴解 問題3 発話表現｜友だちの家から帰る】\n［場面］友だちの家の玄関。\n何と言いますか。"
  );
  assert.deepEqual(picture, {
    src: "/images/n4/N4-L18.webp",
    alt: "友だちの家の玄関。",
    promptWithoutScene: "【N4 聴解 問題3 発話表現｜友だちの家から帰る】\n何と言いますか。",
  });
});

test("getScenePicture returns null without a picture or without a scene", () => {
  assert.equal(getScenePicture("N4-L01", "【N4 聴解 問題1】\n［場面］店。\n何を買いますか。"), null);
  assert.equal(getScenePicture("N4-L18", "何と言いますか。"), null);
});

test("every registered picture has a file, and every file is registered", () => {
  const shown = questions
    .map((q) => getScenePicture(q.id, q.question))
    .filter((p) => p !== null)
    .map((p) => p.src);
  assert.ok(shown.length > 0);
  for (const src of shown) assert.ok(existsSync(new URL(`.${src}`, `${PUBLIC}/`)), src);
  const files = readdirSync(new URL("./images", `${PUBLIC}/`)).flatMap((level) =>
    readdirSync(new URL(`./images/${level}`, `${PUBLIC}/`)).map((f) => `/images/${level}/${f}`)
  );
  assert.deepEqual(files.sort(), [...shown].sort());
});
