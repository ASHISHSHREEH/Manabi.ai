#!/usr/bin/env node
/**
 * Checks that every question with an `audio` filename has a matching, non-empty file in
 * public/audio/<level>/ and that no stray audio file is unused.
 *
 *   npm run check:audio                          # local files only
 *   npm run check:audio -- https://x.app/audio/n4  # also HEAD-check each URL on a live host
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const questions = JSON.parse(readFileSync(join(root, "data/questions.json"), "utf8"));
const withAudio = questions.filter((q) => q.audio && !q.audio.startsWith("https://"));
const liveBase = process.argv[2]?.replace(/\/+$/, "");

const problems = [];
const used = new Map(); // dir -> Set(filename)
for (const q of withAudio) {
  const dir = join(root, "public/audio", q.exam.toLowerCase());
  if (!used.has(dir)) used.set(dir, new Set());
  used.get(dir).add(q.audio);
  const file = join(dir, q.audio);
  if (!existsSync(file)) problems.push(`${q.id}: missing ${file}`);
  else if (statSync(file).size < 1024) problems.push(`${q.id}: ${q.audio} is suspiciously small`);
}
for (const [dir, names] of used) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    if (!names.has(f)) problems.push(`unused file ${join(dir, f)} (no question points to it)`);
  }
}

if (liveBase) {
  for (const q of withAudio) {
    const url = `${liveBase}/${q.audio}`;
    try {
      const res = await fetch(url, { method: "HEAD" });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok) problems.push(`${q.id}: ${url} -> HTTP ${res.status}`);
      else if (!type.startsWith("audio/")) problems.push(`${q.id}: ${url} served as "${type}"`);
    } catch (err) {
      problems.push(`${q.id}: ${url} -> ${err.message}`);
    }
  }
}

console.log(`${withAudio.length} question(s) reference audio${liveBase ? `; live-checked ${liveBase}` : ""}.`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("All audio references resolve.");
